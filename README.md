# Form Builder for SLURM Job Submission

A browser-based form builder that generates and submits SLURM batch jobs. Users can drag-and-drop form fields, save/load templates, and submit job parameters to a SLURM cluster.

## Features

- Build custom forms visually
- Save and load form templates
- Submit SLURM jobs with generated scripts
- **Real-time job monitoring** with status, resource usage, and timeline
- Track current user jobs via SLURM and stored submissions
- Dynamic partition and QoS loading from the cluster
- Download job output and error files
- Auto-refresh job status (30-second intervals)
- Resource usage visualization (CPU time, memory, runtime)

## Job Monitoring Features

The portal provides comprehensive job monitoring capabilities:

### Job Status Tracking
- **Job ID**: Unique identifier for each submitted job
- **Status**: Real-time status (Running, Pending, Completed, Failed, Cancelled)
- **Timeline**: Job state transitions with timestamps

### Resource Usage Monitoring
- **Runtime**: Total elapsed time
- **CPU Time**: Total CPU time consumed
- **Peak Memory**: Maximum memory usage (RSS)
- **Allocated Resources**: CPU cores, GPUs, and other allocated resources

### Interactive Features
- **Auto-refresh**: Toggle automatic status updates every 30 seconds
- **Manual refresh**: Update job status on demand
- **Job filtering**: Filter by status (All, Running, Pending, Finished)
- **Job details**: Detailed view with resource usage charts
- **Output downloads**: Download stdout/stderr files
- **Job cancellation**: Cancel running or pending jobs

## Requirements

- Python 3.11+ (or compatible)
- Flask
- flask-mysqldb
- mysqlclient
- pymysql
- paramiko (for SSH connections to HPC)
- scp (for file transfers)
- A MySQL/MariaDB database
- SSH access to SLURM cluster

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

4. Configure database credentials with environment variables or in `app.py`:

```bash
set MYSQL_HOST=localhost
set MYSQL_USER=root
set MYSQL_PASSWORD=root
set MYSQL_DB=form_builder
set SECRET_KEY=some-secure-random-value
set AUTH_MODE=local

# SSH Configuration for HPC connection
set SSH_HOST=hpc-cluster.example.com
set SSH_PORT=22
set SSH_USER=your-hpc-username
set SSH_KEY_PATH=/path/to/your/ssh/key  # Optional, uses password auth if not set
set SSH_PASSWORD=your-hpc-password      # Optional, uses key auth if not set
```

On Linux/macOS use `export` instead of `set`.

Use `AUTH_MODE=pam` if you want the app to authenticate against system/cluster credentials instead of internal user accounts.

If you prefer, you can also update the `app.config` values directly in `app.py`.

5. Ensure the database exists and your user has access.

## Run

```bash
python app.py
```

Then open `http://localhost:5000` in your browser.

If this is your first time, register a new account at `http://localhost:5000/register` before using the builder.

