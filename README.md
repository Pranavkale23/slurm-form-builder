# Form Builder for SLURM Job Submission

A browser-based form builder that generates and submits SLURM batch jobs. Users can drag-and-drop form fields, save/load templates, and submit job parameters to a SLURM cluster.

## Features

- Build custom forms visually
- Save and load form templates
- Submit SLURM jobs with generated scripts
- Track current user jobs via SLURM and stored submissions
- Dynamic partition and QoS loading from the cluster

## Requirements

- Python 3.11+ (or compatible)
- Flask
- flask-mysqldb
- mysqlclient
- pymysql
- A MySQL/MariaDB database
- SLURM commands available (`sbatch`, `squeue`, `sacctmgr`, `scontrol`, `scancel`)

## Setup

1. Clone the repository or copy the project files.
2. Create a Python virtual environment:

```bash
python -m venv .venv
source .venv/bin/activate    # Linux/macOS
.venv\Scripts\activate      # Windows PowerShell
```

3. Install dependencies:

```bash
pip install -r requirements.txt
```

4. Configure database credentials in `app.py`:

```python
app.config['MYSQL_HOST'] = 'localhost'
app.config['MYSQL_USER'] = 'root'
app.config['MYSQL_PASSWORD'] = 'root'
app.config['MYSQL_DB'] = 'form_builder'
```

5. Ensure the database exists and your user has access.

6. Create required storage directories (should already exist, but verify):

```bash
mkdir -p static/uploads scripts
```

## Running locally

```bash
python app.py
```

Then open `http://localhost:5000` in your browser.

## Deploying on a cluster

1. Confirm with your cluster administrator whether running a web service is allowed.
2. Copy the project to a permitted server or service node.
3. Create and activate a Python virtual environment on that machine.
4. Install dependencies from `requirements.txt`.
5. Configure the MySQL connection in `app.py`.
6. Confirm SLURM commands work from that account:
   - `squeue -u $(whoami)`
   - `sbatch --help`
   - `sacctmgr show qos format=Name -n`
   - `scontrol show qos`
7. Start the app with Gunicorn:

```bash
gunicorn --bind 127.0.0.1:5000 app:app
```

8. Add an nginx reverse proxy if you want HTTP/HTTPS exposure.

## GitHub repository setup

If you want to push this project to GitHub:

1. Initialize git if not already initialized:

```bash
git init
```

2. Add files and commit:

```bash
git add .
git commit -m "Initial commit"
```

3. Create a GitHub repository on GitHub.com.
4. Add the remote and push:

```bash
git remote add origin https://github.com/<your-username>/<repo-name>.git
git branch -M main
git push -u origin main
```

## Notes for cluster deployment

- The job list is user-specific: the app uses your current OS user and SLURM `-u` filtering.
- Partition and QoS fields are loaded from the cluster at runtime if SLURM commands are available.
- Do not commit local state files such as `.venv`, generated scripts, or upload folders.

## Important files

- `app.py` — Flask application and SLURM integration
- `static/builder.js` — form builder UI and client logic
- `requirements.txt` — Python dependencies
- `templates/` — HTML templates for the builder and render pages
- `.gitignore` — files to exclude from Git
