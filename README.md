# OS Lab Studio

OS Lab Studio is an interactive learning application for operating systems and CPU architecture. It includes visual labs, simulations, and a C++ workbench for compiling programs and exploring instruction traces.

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

The script creates a Python virtual environment, installs missing dependencies, and starts the application. Open the frontend address printed in the terminal. Press Ctrl+C to stop both servers.

**Security:** The C++ workbench runs code with your user permissions and is not a security sandbox. Run only trusted code and do not expose the backend publicly.

*This README was generated with AI assistance.*
