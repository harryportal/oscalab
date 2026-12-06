# OS Lab Studio

OS Lab Studio is an interactive learning application for operating systems and CPU architecture. It includes visual labs, simulations, and a C++ workbench for compiling programs and exploring instruction traces.

<img width="1449" height="862" alt="Screenshot 2026-12-06 at 18 53 38" src="https://github.com/user-attachments/assets/33d59354-ed1e-4841-88a8-496e013dcc1c" />


## Requirements

- macOS or Linux x86-64
- Node.js 20 or later and npm
- Python 3.11 and `clang++`
- On Linux, `nm` and `objdump`

## Run locally

From the project directory, run:

```bash
./start.sh
```

**Security:** The C++ workbench runs code with your user permissions and is not a secured sandbox.
