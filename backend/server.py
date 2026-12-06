"""Local-only compiler and x86-64 ptrace instruction tracer. Not a security sandbox."""
import ctypes
import json
import os
import platform
import re
import resource
import shutil
import signal
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from source_map import parse_objdump

HOST = '127.0.0.1'
PORT = int(os.environ.get('OSLAB_PORT', '8765'))
MAX_SOURCE = 6000
MAX_STEPS = 600
LIBC = ctypes.CDLL(None, use_errno=True)
PTRACE_TRACEME, PTRACE_PEEKTEXT, PTRACE_POKETEXT, PTRACE_CONT, PTRACE_SINGLESTEP, PTRACE_GETREGS = 0, 1, 4, 7, 9, 12
class Regs(ctypes.Structure):
    _fields_ = [(x, ctypes.c_ulonglong) for x in ('r15','r14','r13','r12','rbp','rbx','r11','r10','r9','r8','rax','rcx','rdx','rsi','rdi','orig_rax','rip','cs','eflags','rsp','ss','fs_base','gs_base','ds','es','fs','gs')]
LIBC.ptrace.argtypes = [ctypes.c_ulong, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_void_p]
LIBC.ptrace.restype = ctypes.c_long

def ptrace(req, pid, addr=0, data=0):
    ctypes.set_errno(0)
    value = LIBC.ptrace(req, pid, ctypes.c_void_p(addr), ctypes.c_void_p(data))
    if value == -1 and ctypes.get_errno():
        raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))
    return value

def read_stack(pid, rsp, size=128):
    """Stack window around RSP (incl. red zone) from a ptrace-stopped child; None if unreadable."""
    start=(rsp-64)&~0xF
    try:
        with open(f'/proc/{pid}/mem','rb',buffering=0) as mem:
            return {'base':hex(start),'bytes':os.pread(mem.fileno(),size,start).hex()}
    except OSError:
        return None

def compile_trace(source, a, b, c, optimization, mode="function", standard="20"):
    if not isinstance(source, str) or len(source) > MAX_SOURCE:
        raise ValueError('Source must be at most 6000 characters.')
    if mode not in ('function', 'program'):
        raise ValueError('Invalid execution mode.')
    if mode == 'function' and not re.search(r'\bint\s+compute\s*\(\s*int\s+\w+\s*,\s*int\s+\w+\s*,\s*int\s+\w+\s*\)', source):
        raise ValueError('Define int compute(int a, int b, int c).')
    if mode == 'function' and ('#include' in source or re.search(r'\b(main|asm|__asm__|syscall|system|fork|execve)\b', source)):
        raise ValueError('Headers, main(), inline assembly and process/system calls are not supported in function mode.')
    if mode == 'program' and not re.search(r'\b(?:int|auto)\s+main\s*\(', source):
        raise ValueError('Standalone mode requires a main() function.')
    if optimization not in ('0','1','2'):
        raise ValueError('Optimization must be 0, 1, or 2.')
    if standard not in ('11','14','17','20','23'):
        raise ValueError('C++ standard must be 11, 14, 17, 20, or 23.')
    for v in (a,b,c):
        if type(v) is not int or not -10000 <= v <= 10000:
            raise ValueError('Inputs must be integers between -10000 and 10000.')
    if not shutil.which('clang++'):
        raise RuntimeError('clang++ is required on the backend host.')
    if platform.system() == 'Darwin':
        if mode != 'function':
            from qiling_runner import run_program
            result = run_program(source, optimization, MAX_STEPS, standard=standard)
        else:
            from mac_emulator import emulate_function
            result = emulate_function(source, a, b, c, optimization, MAX_STEPS, standard=standard)
        if result.get('trace'):
            result['microarchitecture'] = build_microarchitecture(result['trace'])
        return result
    with tempfile.TemporaryDirectory(prefix='oslab_') as tmp:
        base=Path(tmp)
        cpp=base/'experiment.cpp'
        cpp.write_text(source + ('\nint main(){ volatile int result = compute('+','.join(map(str,(a,b,c)))+'); return result == -2147483648; }\n' if mode == 'function' else '\n'))
        exe=base/'experiment'
        cmd=['clang++',f'-std=c++{standard}','-g',f'-O{optimization}','-fno-inline','-fno-pie','-no-pie','-fno-stack-protector','-Wl,--build-id=none',str(cpp),'-o',str(exe)]
        result=subprocess.run(cmd,capture_output=True,text=True,timeout=8)
        if result.returncode:
            return {'error':'Compilation failed','diagnostics':result.stderr[-5000:]}
        symbol=subprocess.check_output(['nm','-C',str(exe)],text=True,timeout=3)
        target = 'compute(int, int, int)' if mode == 'function' else 'main'
        match=re.search(r'^([0-9a-f]+)\s+[Tt]\s+'+re.escape(target)+r'$',symbol,re.M)
        if not match:
            return {'error':'Could not locate target symbol','diagnostics':'Ensure the target function is defined and not removed by optimization.'}
        start=int(match.group(1),16)
        # Intel syntax: the frontend's memory-operand parser expects [base+disp] operands.
        dis=subprocess.check_output(['objdump','-d','-l','-C','-M','intel',str(exe)],text=True,timeout=3)
        parsed=parse_objdump(dis,target)
        ins={start+x['offset']:x['text'] for x in parsed}
        meta={start+x['offset']:x for x in parsed}
        if not ins:
            return {'error':'No disassembly for compute()'}
        assembly=[{'address':hex(k),'instruction':v,'bytes':meta[k]['bytes'],'line':meta[k]['line']} for k,v in ins.items()]
        if platform.system()!='Linux' or platform.machine() not in ('x86_64','AMD64'):
            return {'error':'Native instruction tracing requires Linux x86-64','assembly':assembly}
        trace=[]
        pid=os.fork()
        if pid==0:
            try:
                resource.setrlimit(resource.RLIMIT_CPU,(2,2))
                resource.setrlimit(resource.RLIMIT_AS,(256*1024*1024,256*1024*1024))
                resource.setrlimit(resource.RLIMIT_FSIZE,(0,0))
                resource.setrlimit(resource.RLIMIT_CORE,(0,0))
                ptrace(PTRACE_TRACEME,0)
                os.execv(str(exe),[str(exe)])
            except BaseException:
                os._exit(127)
        try:
            _,status=os.waitpid(pid,0)
            if not os.WIFSTOPPED(status):
                raise RuntimeError('Child did not stop at exec.')
            old=ptrace(PTRACE_PEEKTEXT,pid,start)
            patched=(old & ~0xff) | 0xcc
            ptrace(PTRACE_POKETEXT,pid,start,patched)
            ptrace(PTRACE_CONT,pid)
            _,status=os.waitpid(pid,0)
            if not os.WIFSTOPPED(status) or os.WSTOPSIG(status)!=signal.SIGTRAP:
                raise RuntimeError('Could not break at compute().')
            ptrace(PTRACE_POKETEXT,pid,start,old)
            regs=Regs()
            ptrace(PTRACE_GETREGS,pid,0,ctypes.addressof(regs))
            regs.rip=start
            # PTRACE_SETREGS = 13
            ptrace(13,pid,0,ctypes.addressof(regs))
            for i in range(MAX_STEPS):
                ptrace(PTRACE_GETREGS,pid,0,ctypes.addressof(regs))
                addr=regs.rip
                if addr not in ins:
                    break
                trace.append({'step':i,'rip':hex(addr),'instruction':ins[addr], 'registers':{k:hex(getattr(regs,k)) for k in ('rax','rbx','rcx','rdx','rdi','rsi','rsp','rbp','rip','eflags')},'memory':read_stack(pid,regs.rsp)})
                ptrace(PTRACE_SINGLESTEP,pid)
                _,status=os.waitpid(pid,0)
                if not os.WIFSTOPPED(status):
                    break
                if os.WSTOPSIG(status)!=signal.SIGTRAP:
                    break
            if trace:
                ptrace(PTRACE_GETREGS,pid,0,ctypes.addressof(regs))
                trace.append({'step':len(trace),'rip':hex(regs.rip),'instruction':'[after final step]','registers':{k:hex(getattr(regs,k)) for k in ('rax','rbx','rcx','rdx','rdi','rsi','rsp','rbp','rip','eflags')},'memory':read_stack(pid,regs.rsp)})
        finally:
            try: os.kill(pid,signal.SIGKILL)
            except ProcessLookupError: pass
            try: os.waitpid(pid,0)
            except ChildProcessError: pass
        return {'assembly':assembly, 'trace':trace,'diagnostics':result.stderr[-2000:],'truncated':len(trace)>=MAX_STEPS,'compiler':'clang++','optimization':optimization,'mode':mode,'target':target,'microarchitecture':build_microarchitecture(trace),'executionBackend':'Clang ELF + ptrace single-stepping (Linux x86-64)'}


def classify_instruction(instruction):
    """Pedagogical instruction classification; not actual CPU pipeline telemetry."""
    op=instruction.strip().split(' ',1)[0].lower()
    if op.startswith(('j','call','ret')): return 'branch', 1
    if op.startswith(('mul','imul','div','idiv')): return 'integer-multiply-divide', 3 if 'div' not in op else 12
    if op.startswith(('mov','lea','push','pop','cmp','test')): return 'load-store-or-address', 2
    if op.startswith(('add','sub','xor','and','or','shl','shr','inc','dec')): return 'integer-alu', 1
    if op.startswith(('v','f','xmm')): return 'vector-or-fp', 4
    return 'other', 1

def build_microarchitecture(trace):
    """Explicitly hypothetical 2-wide pipeline schedule, not measured uops/ROB/ports."""
    output=[]
    last_retire=0
    for i,frame in enumerate(trace):
        if frame['instruction'].startswith('['): break
        unit,latency=classify_instruction(frame['instruction'])
        fetch=i//2
        decode=fetch+1
        rename=decode+1
        issue=rename+1
        complete=issue+latency
        retire=max(complete,last_retire+1)
        last_retire=retire
        output.append({'step':i,'instruction':frame['instruction'],'unit':unit,'latency':latency,'fetch':fetch,'decode':decode,'rename':rename,'issue':issue,'complete':complete,'retire':retire,'robSlot':i%32})
    return {'model':'Illustrative 2-wide pipeline; not measured CPU microarchitecture','entries':output,'assumptions':['Simplified instruction classification, not decoded micro-ops','No true dependencies, speculation, cache misses, or resource conflicts modeled','ROB slots are illustrative positions, not hardware contents']}

def health():
    native=platform.system()=='Linux' and platform.machine() in ('x86_64','AMD64')
    if native:
        return {'ok':True,'compiler':bool(shutil.which('clang++')),'standalone':True,'tracer':'ptrace'}
    from qiling_runner import available
    qiling=platform.system()=='Darwin' and available()
    return {'ok':True,'compiler':bool(shutil.which('clang++')),'standalone':qiling,'tracer':'unicorn+qiling' if qiling else 'unicorn'}

class Handler(BaseHTTPRequestHandler):
    def send(self, status, payload):
        body=json.dumps(payload).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        origin = self.headers.get('Origin', '')
        if re.fullmatch(r'http://(?:localhost|127\.0\.0\.1):[0-9]{1,5}', origin):
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Headers','Content-Type')
        self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_OPTIONS(self): self.send(204,{})
    def do_GET(self):
        if self.path.startswith('/api/ostep/source?'):
            from urllib.parse import parse_qs, urlsplit
            from ostep_cpp import source_example
            try:
                chapter = int(parse_qs(urlsplit(self.path).query).get('chapter', [''])[0])
                mode = parse_qs(urlsplit(self.path).query).get('mode', ['host'])[0]
                return self.send(200, source_example(chapter, mode))
            except (ValueError, RuntimeError) as exc:
                return self.send(400, {'error': str(exc)})
        if self.path!='/api/health':
            return self.send(404,{'error':'Not found'})
        self.send(200,health())
    def do_POST(self):
        if self.path not in ('/api/trace', '/api/ostep', '/api/ostep/format'):
            return self.send(404,{'error':'Not found'})
        if self.path in ('/api/ostep', '/api/ostep/format'):
            origin = self.headers.get('Origin', '')
            host = self.headers.get('Host', '')
            content_type = self.headers.get('Content-Type', '').split(';', 1)[0].strip().lower()
            if (origin and not re.fullmatch(r'http://(?:localhost|127\.0\.0\.1):[0-9]{1,5}', origin)) or not re.fullmatch(r'(?:localhost|127\.0\.0\.1):[0-9]{1,5}', host):
                return self.send(403, {'error': 'Only localhost origins are allowed.'})
            if content_type != 'application/json':
                return self.send(415, {'error': 'Content-Type must be application/json.'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if size<=0 or size>(80000 if self.path in ('/api/ostep', '/api/ostep/format') else 12000): return self.send(413,{'error':'Request too large'})
            data=json.loads(self.rfile.read(size))
            if self.path == '/api/ostep/format':
                from ostep_cpp import format_source
                return self.send(200, {'source': format_source(data.get('source'))})
            if self.path == '/api/ostep':
                from ostep_cpp import observe
                return self.send(200, observe(data.get('chapter'), data.get('count', 3), data.get('source'), data.get('mode', 'host'), data.get('variant', 0)))
            result=compile_trace(data.get('source'),data.get('a',0),data.get('b',0),data.get('c',0),data.get('optimization','0'),data.get('mode','function'),data.get('standard','20'))
            self.send(200,result)
        except (ValueError,RuntimeError,subprocess.TimeoutExpired,OSError) as exc:
            self.send(400,{'error':str(exc)})
        except Exception as exc:
            self.send(500,{'error':f'Backend error: {type(exc).__name__}'})

if __name__=='__main__':
    print(f'OS Lab local tracing server on http://{HOST}:{PORT} (NOT a security sandbox)',flush=True)
    HTTPServer((HOST,PORT),Handler).serve_forever()
