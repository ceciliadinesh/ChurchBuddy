# ChurchBuddy

ChurchBuddy is a church lector management system with AI-powered features. It helps church administrators manage lectors, collect monthly availability, organise Mass schedules and assignments, and retrieve information using natural-language questions.

## Features

- **Lector Management:** Maintain lector details and manage the lector directory.
- **Lector Registration:** Collect lector information through Google Forms and Google Apps Script.
- **Availability Management:** Create monthly availability forms and manage submissions.
- **Mass Scheduling:** Manage Mass timings, slots, and lector assignments.
- **Date Management:** Manage frozen dates and unavailable dates.
- **Sunday Scheduling:** Manage Sunday Mass slots and scheduling notes.
- **AI Assistant:** Ask questions about church information using natural language.
- **Text Extraction:** Extract text from uploaded PDF documents and images using OCR.
- **Schedule Export:** Export schedules in PDF, Excel, and PNG formats.

## Technology Stack

| Technology | Purpose |
|---|---|
| React, Vite | Frontend |
| FastAPI (Python) | Main application API |
| Node.js, Express | AI backend |
| Python | Separate AI service |
| PostgreSQL | Database |
| Ollama | Runs AI models locally |
| Llama 3.2 (3B) | Default language model |
| Qwen 2.5 (3B) | Alternative supported model |
| Tesseract OCR | Text extraction from images |
| Google Forms, Google Apps Script | Lector information collection |
| Caddy | Reverse proxy |
| ngrok | Public access through a tunnel |

## Requirements

Before running the project, make sure the following are installed:

- macOS
- Python 3 with virtual environment support
- Node.js and npm
- PostgreSQL
- Ollama
- Tesseract OCR
- Caddy
- ngrok

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/ceciliadinesh/ChurchBuddy.git
```

### 2. Open the project folder

```bash
cd ChurchBuddy
```

### 3. Start PostgreSQL

Make sure PostgreSQL is running before starting the application.

### 4. Start ChurchBuddy

Run the following command from the project folder:

```bash
chmod +x start.sh
./start.sh
```

The startup script launches the application services.

## Service Ports

| Service | Port |
|---|---:|
| Caddy | 8080 |
| React Frontend | 5173 |
| FastAPI Backend | 8000 |
| Node.js AI Backend | 3002 |
| Python AI Service | 8001 |

## Accessing the Application

- **Local URL:** http://127.0.0.1:8080
- **Public URL:** https://abdomen-delicate-coexist.ngrok-free.dev

**Note:** The public URL works only while the ngrok tunnel is active. Your ngrok URL may change when a new tunnel is started.

## Stopping the Application

To stop the application, open the terminal in the project folder and run:

```bash
./stop.sh
```

This stops the application services and ngrok tunnel. PostgreSQL is left running.

## Troubleshooting

### Check Running Services

Use the following command to check whether the application services are running:

```bash
for p in 8000 8001 3002 5173 8080; do
  if lsof -tiTCP:$p -sTCP:LISTEN >/dev/null; then
    echo "RUNNING: $p"
  else
    echo "STOPPED: $p"
  fi
done
```

### Check Service Logs

Application service logs are stored in:

```text
/tmp/churchbuddy-run/
```

If a service fails to start, check its corresponding `.log` file for error messages.

## Daily Development Workflow

1. Open the ChurchBuddy project folder in Visual Studio Code.
2. Open the integrated terminal.
3. Run `./start.sh` to start the application.
4. Open http://127.0.0.1:8080 in your browser.
5. Continue working on and testing the project.
6. Run `./stop.sh` when you finish.

## GitHub Repository

**Repository Link:** https://github.com/ceciliadinesh/ChurchBuddy

The repository contains the project source code and this README file with setup and usage instructions.
