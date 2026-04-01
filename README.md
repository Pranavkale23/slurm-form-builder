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

1. Clone the repository .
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

## Run

```bash
python app.py
```

Then open `http://localhost:5000` in your browser.

