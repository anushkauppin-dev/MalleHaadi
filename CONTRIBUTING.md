# Contributing to MalleHaadi

Thanks for helping. This guide covers how to propose a change, how to check it before you open a pull request, and how to set up the project on Windows.

## Before you start

- **Small fixes** (typos, docs, a failing test): open a pull request directly.
- **Larger changes** (new features, changes to routing or report assessment, new dependencies): open an issue first and describe what you want to do, so the change fits the project before you spend time on it.

## Workflow

1. Fork the repository and clone your fork.
2. Add the original repository as `upstream` and keep your `main` up to date:
   ```bash
   git remote add upstream https://github.com/suprithdotenv/MalleHaadi.git
   git fetch upstream && git merge upstream/main
   ```
3. Create a branch for your change, for example `fix/report-photo-upload` or `docs/windows-setup`.
4. Make focused commits. One logical change per commit.
5. Push the branch to your fork and open a pull request against `main`. Say what changed, why, and how you tested it.

### Commit messages

The history uses [Conventional Commits](https://www.conventionalcommits.org/) with a scope where it helps:

```
feat(backend): add underpass intelligence with documented and OSM records
fix(frontend): keep the route panel open after a reroute
docs: add Windows setup notes
test(backend): cover reports without a photo
```

Common types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`.

## Checking your change

Run the unit tests before every pull request. They need neither Docker nor the database:

```bash
backend/.venv/bin/python -m pytest backend/tests
```

If you change the frontend, make sure it still builds:

```bash
cd frontend && npm run build
```

The API, routing and browser tests are described under [Testing](README.md#testing) in the README. They call `/demo/reset`, which deletes stored reports, so always run them against a separate API instance on port 8020, never the one you use.

## Things not to commit

- `.env` files or any real API keys (`ANTHROPIC_API_KEY`, `ORS_API_KEY`)
- Generated data: `geodata/`, `tools/`, `backend/uploads/`, `frontend/dist/`
- Changes to `frontend/package-lock.json` unless you added or upgraded a dependency on purpose

These are covered by `.gitignore` except the lockfile, so check `git status` before you commit.

## Windows setup

The [Quick start](README.md#quick-start) is written for Linux and macOS. On Windows, part of the project runs natively and part needs WSL2.

### What works natively

The backend unit tests, the API and the frontend run in PowerShell with Python 3.12+ and Node 20+. Python virtual environments on Windows keep their programs in `.venv\Scripts` instead of `.venv/bin`.

```powershell
# Backend environment and unit tests
cd backend
py -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m pytest tests
cd ..

# Frontend
Copy-Item frontend\.env.example frontend\.env
cd frontend
npm install
npm run dev -- --port 5173
```

Start the API with a selector event loop on Windows (see [Database connection on Windows](#database-connection-on-windows)):

```powershell
cd backend
.\.venv\Scripts\python -m uvicorn app.main:app --port 8010 --loop asyncio:SelectorEventLoop
```

Environment variables are set differently in PowerShell. For example, the test API from the README is started like this:

```powershell
cd backend
$env:DEMO_MODE = "1"; $env:PERSIST_REPORTS = "0"; $env:UPLOAD_DIR = "$env:TEMP\rr-uploads"
.\.venv\Scripts\python -m uvicorn app.main:app --port 8020 --loop asyncio:SelectorEventLoop
```

Without the database the API still starts and serves `/docs`, but logs that PostGIS is unavailable, and features that need map data will not work.

### What needs WSL2

`scripts/setup_geo.sh` builds the map data, database and routing graph. It is a bash script that downloads a Linux `pmtiles` binary and uses `.venv/bin` paths, so it does not run in PowerShell or Git Bash. To build the full geospatial stack on Windows, use [WSL2](https://learn.microsoft.com/windows/wsl/install) with Docker Desktop's WSL integration turned on, and follow the Quick start inside the WSL shell.

### Database connection on Windows

psycopg's async pool cannot run on the `ProactorEventLoop`, which is uvicorn's default event loop on Windows. `--loop asyncio:SelectorEventLoop` tells uvicorn to use a loop psycopg supports.

If you start the API without it, the app still runs but switches PostGIS off, logs a warning that gives the command above, and answers requests that need the database with 503 straight away. Running the API inside WSL2 also avoids the problem.
