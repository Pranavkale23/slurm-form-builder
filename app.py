import pymysql
pymysql.install_as_MySQLdb()

import json
import os
import io
import csv
import uuid
import getpass

from werkzeug.utils import secure_filename
from flask import Flask, request, jsonify, render_template, make_response
from flask_mysqldb import MySQL

import subprocess
import random

app = Flask(__name__)

# ================= CONFIG =================

app.config['MYSQL_HOST'] = 'localhost'
app.config['MYSQL_USER'] = 'root'
app.config['MYSQL_PASSWORD'] = 'root'
app.config['MYSQL_DB'] = 'form_builder'
app.config['MYSQL_CURSORCLASS'] = 'DictCursor'

UPLOAD_FOLDER = 'static/uploads'
SCRIPT_FOLDER = 'scripts'
FORM_SCHEMA_FILE = 'saved_form.json'
TEMPLATE_FILE = 'templates.json'

app.config['UPLOAD_FOLDER'] = UPLOAD_FOLDER

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(SCRIPT_FOLDER, exist_ok=True)

mysql = MySQL(app)

current_form_schema = {}
templates_cache = []


def load_saved_form():
    global current_form_schema
    if os.path.exists(FORM_SCHEMA_FILE):
        try:
            with open(FORM_SCHEMA_FILE, 'r', encoding='utf-8') as f:
                current_form_schema = json.load(f)
        except Exception as e:
            print(f"[SAVE FORM] Failed to load saved form schema: {e}")


def persist_saved_form(schema):
    try:
        with open(FORM_SCHEMA_FILE, 'w', encoding='utf-8') as f:
            json.dump(schema, f)
    except Exception as e:
        print(f"[SAVE FORM] Failed to persist form schema: {e}")


def load_templates():
    global templates_cache
    if os.path.exists(TEMPLATE_FILE):
        try:
            with open(TEMPLATE_FILE, 'r', encoding='utf-8') as f:
                templates_cache = json.load(f) or []
                if not isinstance(templates_cache, list):
                    templates_cache = []
        except Exception as e:
            print(f"[TEMPLATES] Failed to load templates: {e}")
            templates_cache = []
    else:
        templates_cache = []


def persist_templates(templates):
    try:
        with open(TEMPLATE_FILE, 'w', encoding='utf-8') as f:
            json.dump(templates, f, indent=2)
    except Exception as e:
        print(f"[TEMPLATES] Failed to persist templates: {e}")


def get_slurm_partitions():
    if os.name == 'nt':
        return []

    try:
        result = subprocess.run(
            ["sinfo", "-h", "-o", "%P"],
            capture_output=True,
            text=True,
            check=False
        )
        if result.returncode != 0 or not result.stdout.strip():
            return []

        partitions = set()
        for line in result.stdout.splitlines():
            name = line.strip().replace('*', '').strip()
            if name:
                partitions.add(name)
        return sorted(partitions)
    except Exception as e:
        print(f"[SLURM] Failed to query partitions: {e}")
        return []


def get_slurm_qos():
    if os.name == 'nt':
        return []

    try:
        result = subprocess.run(
            ["sacctmgr", "show", "qos", "format=Name", "-n"],
            capture_output=True,
            text=True,
            check=False
        )
        if result.returncode == 0 and result.stdout.strip():
            qos = [line.strip() for line in result.stdout.splitlines() if line.strip()]
            return sorted(set(qos))
    except Exception:
        pass

    try:
        result = subprocess.run(
            ["scontrol", "show", "qos"],
            capture_output=True,
            text=True,
            check=False
        )
        if result.returncode == 0 and result.stdout.strip():
            qos = set()
            for line in result.stdout.splitlines():
                for part in line.split():
                    if part.startswith("Name="):
                        qos.add(part.split("=", 1)[1])
            return sorted(qos)
    except Exception as e:
        print(f"[SLURM] Failed to query QoS: {e}")

    return []


@app.route('/cluster-options', methods=['GET'])
def cluster_options():
    partitions = get_slurm_partitions()
    qos = get_slurm_qos()
    return jsonify({
        "partitions": partitions,
        "qos": qos
    })

# ================= DATABASE SCHEMA HELPERS =================

def get_current_username():
    return os.getenv('USER') or os.getenv('USERNAME') or getpass.getuser()


def ensure_db_schema():
    try:
        cur = mysql.connection.cursor()

        schema_updates = [
            ("username", "`username` VARCHAR(255)"),
            ("job_id", "`job_id` VARCHAR(100)"),
            ("job_name", "`job_name` VARCHAR(255)"),
            ("application", "`application` VARCHAR(100)"),
            ("status", "`status` VARCHAR(50)"),
            ("partition", "`partition` VARCHAR(100)"),
            ("workdir", "`workdir` VARCHAR(500)"),
            ("input_file", "`input_file` VARCHAR(500)"),
            ("output_path", "`output_path` VARCHAR(500)"),
            ("error_path", "`error_path` VARCHAR(500)"),
            ("script_path", "`script_path` VARCHAR(500)")
        ]

        for col, definition in schema_updates:
            cur.execute("SHOW COLUMNS FROM form_submissions LIKE %s", (col,))
            if not cur.fetchone():
                cur.execute(f"ALTER TABLE form_submissions ADD COLUMN {definition}")

        cur.close()
        mysql.connection.commit()
    except Exception as e:
        print("[DB SCHEMA] Unable to ensure schema columns:", e)

# ================= ROUTES =================

@app.route('/')
def builder():
    return render_template("builder.html")


@app.route('/form')
def render_form():
    return render_template("render.html")


# ================= SAVE FORM =================

@app.route('/save', methods=['POST'])
def save_form():
    global current_form_schema
    try:
        data = request.get_json()

        if not data or 'fields' not in data:
            return jsonify({"error": "Invalid schema"}), 400

        current_form_schema = data
        persist_saved_form(data)

        return jsonify({"status": "saved"})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/get-form', methods=['GET'])
def get_form():
    if not current_form_schema:
        return jsonify({"fields": []}), 404

    return jsonify(current_form_schema)


@app.route('/templates', methods=['GET'])
def get_templates():
    return jsonify(templates_cache)


@app.route('/templates', methods=['POST'])
def save_template():
    global templates_cache
    try:
        data = request.get_json()
        if not data or 'name' not in data or 'schema' not in data:
            return jsonify({"error": "Invalid template data"}), 400

        template = {
            "id": str(uuid.uuid4()),
            "name": data['name'],
            "schema": data['schema']
        }

        for idx, existing in enumerate(templates_cache):
            if existing.get('name') == data['name']:
                template['id'] = existing.get('id', template['id'])
                templates_cache[idx] = template
                break
        else:
            templates_cache.append(template)

        persist_templates(templates_cache)
        return jsonify({"status": "saved", "template": template})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/templates/rename', methods=['POST'])
def rename_template():
    global templates_cache
    try:
        data = request.get_json()
        if not data or 'old_name' not in data or 'new_name' not in data:
            return jsonify({"error": "Invalid rename request"}), 400

        old_name = data['old_name']
        new_name = data['new_name']
        if old_name == new_name:
            return jsonify({"status": "no_change"})

        template = next((t for t in templates_cache if t.get('name') == old_name), None)
        if not template:
            return jsonify({"error": "Template not found"}), 404

        if any(t.get('name') == new_name for t in templates_cache):
            return jsonify({"error": "Target template name already exists"}), 400

        template['name'] = new_name
        persist_templates(templates_cache)
        return jsonify({"status": "renamed", "template": template})

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ================= SUBMIT =================

@app.route('/submit', methods=['POST'])
def submit_form():
    try:
        data = request.form.to_dict(flat=True)

        if not data:
            data = request.get_json(silent=True) or {}

        if not data and not request.files:
            return jsonify({"error": "No data received"}), 400

        data.pop('g-recaptcha-response', None)

        # ===== FILE UPLOAD =====
        for key in request.files:
            file = request.files[key]
            if file and file.filename:
                filename = secure_filename(file.filename)
                unique_filename = f"{uuid.uuid4().hex}_{filename}"
                filepath = os.path.join(app.config['UPLOAD_FOLDER'], unique_filename)
                file.save(filepath)
                data[key] = f"/{filepath.replace(os.sep, '/')}"

        cleaned_data = {k: v for k, v in data.items() if v not in ("", None)}

        print("FORM DATA:", cleaned_data)

        # ===== GENERATE SCRIPT =====
        script_content = generate_script(cleaned_data)

        script_name = f"job_{uuid.uuid4().hex}.sh"
        script_path = os.path.join(SCRIPT_FOLDER, script_name)

        with open(script_path, "w") as f:
            f.write(script_content)

        os.chmod(script_path, 0o755)

        # ===== SUBMIT JOB =====
        if os.name == "nt":  # Windows TEST MODE
            job_id = str(random.randint(10000, 99999))
            output = f"Submitted batch job {job_id}"
            job_status = 'COMPLETED'
        else:
            job_status = 'SUBMITTED'
            result = subprocess.run(
                ["sbatch", script_path],
                capture_output=True,
                text=True
            )

            print("SBATCH STDOUT:", result.stdout)
            print("SBATCH STDERR:", result.stderr)

            if result.returncode != 0:
                return jsonify({
                    "error": "Job submission failed",
                    "details": result.stderr
                }), 500

            output = result.stdout.strip()

            if "Submitted batch job" in output:
                job_id = output.split()[-1]
            else:
                return jsonify({
                    "error": "Job ID extraction failed",
                    "output": output
                }), 500

        # ===== STORE IN DB =====
        cleaned_data['job_id'] = job_id

        def get_clean_value(field_name, default=''):
            for key, value in cleaned_data.items():
                if key.lower().startswith(field_name.lower()) and value:
                    return value
            return default

        job_name = get_clean_value('jobname', get_clean_value('application', 'unnamed_job'))
        application = get_clean_value('application', '')
        partition = get_clean_value('partition', '')
        workdir = get_clean_value('workdir', '')
        input_file = get_clean_value('input_file', '')
        output_path = get_clean_value('output', '')
        error_path = get_clean_value('error', '')

        cur = mysql.connection.cursor()
        username = get_current_username()

        cur.execute(
            "INSERT INTO form_submissions (`username`, `submission_json`, `job_id`, `job_name`, `application`, `status`, `partition`, `workdir`, `input_file`, `output_path`, `error_path`, `script_path`) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
            (
                username,
                json.dumps(cleaned_data),
                job_id,
                job_name,
                application,
                job_status,
                partition,
                workdir,
                input_file,
                output_path,
                error_path,
                script_path
            )
        )
        mysql.connection.commit()
        cur.close()

        return jsonify({
            "status": "submitted",
            "job_id": job_id,
            "message": output
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ================= FILE UPLOAD =================

@app.route('/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({"error": "No file part"}), 400

    file = request.files['file']

    if file.filename == '':
        return jsonify({"error": "No selected file"}), 400

    filename = secure_filename(file.filename)
    unique_filename = f"{uuid.uuid4().hex}_{filename}"
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], unique_filename)
    file.save(filepath)

    return jsonify({
        "url": f"/{filepath.replace(os.sep, '/')}"
    })


# ================= SUBMISSIONS =================

@app.route('/submissions', methods=['GET'])
def get_submissions():
    try:
        cur = mysql.connection.cursor()
        cur.execute("SELECT submission_json, created_at FROM form_submissions ORDER BY created_at DESC")
        rows = cur.fetchall()
        cur.close()

        submissions = []
        for row in rows:
            sub_data = json.loads(row['submission_json'])
            sub_data['submitted_at'] = row['created_at'].strftime('%Y-%m-%d %H:%M:%S')
            submissions.append(sub_data)

        return jsonify(submissions)

    except Exception:
        return jsonify([])


# ================= EXPORT CSV =================

@app.route('/export-csv')
def export_csv():
    try:
        cur = mysql.connection.cursor()
        cur.execute("SELECT submission_json FROM form_submissions ORDER BY created_at DESC")
        rows = cur.fetchall()
        cur.close()

        submissions = [json.loads(row['submission_json']) for row in rows]

        if not submissions:
            return "No submissions yet", 404

        si = io.StringIO()

        all_keys = set()
        for sub in submissions:
            all_keys.update(sub.keys())

        writer = csv.DictWriter(si, fieldnames=sorted(list(all_keys)))
        writer.writeheader()
        writer.writerows(submissions)

        output = make_response(si.getvalue())
        output.headers["Content-Disposition"] = "attachment; filename=submissions.csv"
        output.headers["Content-type"] = "text/csv"

        return output

    except Exception:
        return "Error exporting CSV", 500


# ================= JOBS API =================
@app.route('/jobs', methods=['GET'])
def get_jobs():
    def safe_value(value, default='N/A'):
        return value if value else default

    def find_meta_field(meta, field_prefix, default='N/A'):
        submission_json = meta.get('submission_json', {})
        if isinstance(submission_json, dict):
            for key, value in submission_json.items():
                if key.lower().startswith(field_prefix.lower()) and value:
                    return value
        return default

    username = os.getenv('USER') or os.getenv('USERNAME') or getpass.getuser()
    jobs = []
    active_job_ids = set()
    job_meta = {}

    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            "SELECT `submission_json`, `created_at`, `job_id`, `job_name`, `application`, `status`, `partition`, `workdir`, `input_file`, `output_path`, `error_path` FROM form_submissions WHERE `username` = %s",
            (username,)
        )
        rows = cur.fetchall()
        cur.close()

        for row in rows:
            if not row.get('job_id'):
                continue

            job_id = str(row['job_id'])
            job_meta[job_id] = {
                "job_id": job_id,
                "job_name": safe_value(row.get('job_name'), ''),
                "application": safe_value(row.get('application'), ''),
                "status": safe_value(row.get('status'), 'COMPLETED'),
                "partition": safe_value(row.get('partition'), 'N/A'),
                "workdir": safe_value(row.get('workdir'), 'N/A'),
                "input_file": safe_value(row.get('input_file'), 'N/A'),
                "output_path": safe_value(row.get('output_path'), 'N/A'),
                "error_path": safe_value(row.get('error_path'), 'N/A'),
                "created_at": row['created_at'].strftime('%Y-%m-%d %H:%M:%S') if row.get('created_at') else 'N/A',
                "submission_json": json.loads(row['submission_json']) if isinstance(row['submission_json'], str) else row['submission_json']
            }
        
    except Exception:
        job_meta = {}

    if os.name != 'nt':
        try:
            result = subprocess.run(
                ["squeue", "-h", "-u", username, "-o", "%i|%j|%P|%l|%L|%S|%T"],
                capture_output=True,
                text=True
            )
            if result.returncode == 0:
                for line in result.stdout.strip().splitlines():
                    if not line.strip():
                        continue
                    parts = line.split("|")
                    if len(parts) < 7:
                        continue
                    job_id, name, partition, timelimit, timeleft, start_time, state = parts[:7]
                    job_id = job_id.strip()
                    meta = job_meta.get(job_id, {})
                    status = state.strip() or 'RUNNING'
                    jobs.append({
                        "job_id": job_id,
                        "name": safe_value(meta.get('job_name'), name.strip() or 'N/A'),
                        "application": safe_value(meta.get('application'), 'N/A'),
                        "location": safe_value(meta.get('workdir'), safe_value(meta.get('input_file'), 'N/A')),
                        "partition": partition.strip() or 'N/A',
                        "timelimit": timelimit.strip() or 'N/A',
                        "timeleft": timeleft.strip() or 'N/A',
                        "start_time": start_time.strip() or safe_value(meta.get('created_at'), 'N/A'),
                        "status": status,
                        "output_path": safe_value(meta.get('output_path'), 'N/A'),
                        "error_path": safe_value(meta.get('error_path'), 'N/A'),
                        "cancelable": status.upper() in ['RUNNING', 'PENDING'],
                        "details_available": True
                    })
                    active_job_ids.add(job_id)
        except Exception:
            pass

    for job_id, meta in job_meta.items():
        if job_id not in active_job_ids:
            jobs.append({
                "job_id": job_id,
                "name": safe_value(meta.get('job_name'), meta.get('application') or 'N/A'),
                "application": safe_value(meta.get('application'), 'N/A'),
                "partition": safe_value(meta.get('partition'), 'N/A'),
                "timelimit": safe_value(find_meta_field(meta, 'walltime'), 'N/A'),
                "timeleft": 'N/A',
                "start_time": safe_value(meta.get('created_at'), 'N/A'),
                "status": meta.get('status', 'COMPLETED'),
                "location": safe_value(meta.get('workdir'), safe_value(meta.get('input_file'), 'N/A')),
                "output_path": safe_value(meta.get('output_path'), 'N/A'),
                "error_path": safe_value(meta.get('error_path'), 'N/A'),
                "cancelable": False,
                "details_available": True
            })

    return jsonify(jobs)


@app.route('/job-details', methods=['GET'])
def job_details():
    job_id = request.args.get('job_id')
    if not job_id:
        return jsonify({"error": "Missing job_id"}), 400

    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            "SELECT `submission_json`, `created_at`, `job_id`, `job_name`, `application`, `status`, `partition`, `workdir`, `input_file`, `output_path`, `error_path`, `script_path` FROM form_submissions WHERE `job_id` = %s AND `username` = %s",
            (job_id, username)
        )
        row = cur.fetchone()
        cur.close()

        if not row:
            return jsonify({"error": "Job not found"}), 404

        submission = row['submission_json']
        if isinstance(submission, str):
            submission = json.loads(submission)

        status = row.get('status') or 'COMPLETED'
        details = {
            "job_id": row['job_id'],
            "job_name": row.get('job_name'),
            "application": row.get('application'),
            "status": status,
            "partition": row.get('partition'),
            "workdir": row.get('workdir'),
            "input_file": row.get('input_file'),
            "output_path": row.get('output_path'),
            "error_path": row.get('error_path'),
            "script_path": row.get('script_path'),
            "created_at": row['created_at'].strftime('%Y-%m-%d %H:%M:%S') if row.get('created_at') else None,
            "submission": submission,
            "timeline": [
                {"state": "SUBMITTED", "time": row['created_at'].strftime('%Y-%m-%d %H:%M:%S') if row.get('created_at') else 'N/A'}
            ],
            "usage": []
        }

        if os.name != 'nt':
            try:
                queue_result = subprocess.run(
                    ["squeue", "-h", "-j", job_id, "-o", "%T|%S"],
                    capture_output=True,
                    text=True
                )
                if queue_result.returncode == 0 and queue_result.stdout.strip():
                    for line in queue_result.stdout.strip().splitlines():
                        state, start_time = [part.strip() for part in line.split("|", 1)]
                        if state:
                            details['status'] = state
                            details['timeline'].append({"state": state, "time": start_time or 'N/A'})
            except Exception:
                pass

            try:
                sacct_result = subprocess.run(
                    ["sacct", "-j", job_id, "--format=JobID,State,Elapsed,MaxRSS,AllocTRES%30"],
                    capture_output=True,
                    text=True
                )
                if sacct_result.returncode == 0 and sacct_result.stdout.strip():
                    usage_lines = sacct_result.stdout.strip().splitlines()
                    if len(usage_lines) > 1:
                        details['usage'] = usage_lines[1:]
            except Exception:
                pass

        return jsonify(details)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/cancel-job', methods=['POST'])
def cancel_job():
    data = request.get_json() or {}
    job_id = data.get('job_id')

    if not job_id:
        return jsonify({"error": "Missing job_id"}), 400

    username = get_current_username()
    if os.name == 'nt':
        cur = mysql.connection.cursor()
        cur.execute("UPDATE form_submissions SET status = %s WHERE job_id = %s AND `username` = %s", ('CANCELLED', job_id, username))
        mysql.connection.commit()
        cur.close()
        return jsonify({"status": "cancelled", "job_id": job_id})

    result = subprocess.run(["scancel", job_id], capture_output=True, text=True)
    if result.returncode != 0:
        return jsonify({"error": result.stderr.strip() or 'Failed to cancel job'}), 500

    try:
        cur = mysql.connection.cursor()
        cur.execute("UPDATE form_submissions SET status = %s WHERE job_id = %s AND `username` = %s", ('CANCELLED', job_id, username))
        mysql.connection.commit()
        cur.close()
    except Exception:
        pass

    return jsonify({"status": "cancelled", "job_id": job_id})


@app.route('/list-dir', methods=['GET'])
def list_dir():
    username = os.getenv('USER') or os.getenv('USERNAME') or getpass.getuser()
    base_paths = []

    if os.name == 'nt':
        home_dir = os.path.expanduser('~')
        base_paths.append(home_dir)

        try:
            import string
            import ctypes
            bitmask = ctypes.windll.kernel32.GetLogicalDrives()
            for i in range(26):
                if bitmask & (1 << i):
                    drive = f"{string.ascii_uppercase[i]}:\\"
                    base_paths.append(drive)
        except Exception:
            pass
    else:
        candidate_paths = [f"/home/{username}", '/home', '/scratch', '/project', '/']
        for p in candidate_paths:
            if os.path.exists(p) and p not in base_paths:
                base_paths.append(p)

    requested_path = request.args.get('path', '')

    # Root view
    if not requested_path:
        return jsonify({
            "current_path": "root",
            "items": [{"name": p, "path": p, "is_dir": True} for p in base_paths]
        })

    # Security check
    requested_path = os.path.abspath(requested_path)
    if not any(requested_path.startswith(os.path.abspath(bp)) for bp in base_paths):
        return jsonify({"error": "Access denied"}), 403

    try:
        items = []
        for name in os.listdir(requested_path):
            full_path = os.path.join(requested_path, name)

            items.append({
                "name": name,
                "path": full_path,
                "is_dir": os.path.isdir(full_path)
            })

        return jsonify({
            "current_path": os.path.abspath(requested_path),
            "items": sorted(items, key=lambda x: (not x['is_dir'], x['name'].lower()))
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500
        return jsonify({"error": str(e)}), 500

@app.route('/modules', methods=['GET'])
def get_modules():
    try:
        result = subprocess.run(
            "module avail 2>&1",
            shell=True,
            capture_output=True,
            text=True
        )
        modules = list(set(result.stdout.split()))
        modules.sort()
        return jsonify(modules[:200])
    except:
        return jsonify([])

@app.route('/download-script', methods=['POST'])
def download_script():
    try:
        data = request.get_json()

        if not data:
            return "No data received", 400

        script_content = generate_script(data)

        response = make_response(script_content)
        response.headers["Content-Disposition"] = "attachment; filename=user_script.sh"
        response.headers["Content-Type"] = "text/plain"

        return response

    except Exception as e:
        return str(e), 500


@app.route('/zip-folder', methods=['POST'])
def zip_folder():
    data = request.get_json()
    folder = data.get("folder")

    zip_name = f"{folder}.zip"

    try:
        subprocess.run(["zip", "-r", zip_name, folder], check=True)
        return jsonify({"zip": zip_name})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ================= SCRIPT GENERATOR =================

def generate_script(data):

    def get_value(field_type, default=None):
        for key, value in data.items():
            if key.lower().startswith(field_type.lower()) and value:
                return value
        return default

    account = get_value("account", "") or get_value("projectid", "")
    jobname = get_value("jobname", "my_job")
    nodes = int(get_value("nodes") or 1)
    walltime = get_value("walltime", "00:30:00")
    qos = get_value("qos", "normal")
    memory = get_value("memory", "")
    partition = get_value("partition", "standard")

    # Application details (must be placed before workdir resolution)
    application = get_value("application", "")
    input_file = get_value("input_file", "")
    arguments = get_value("arguments", "")
    workdir_app = get_value("workdir", "")  # from app-specific field

    # Custom script block
    script_block = get_value("script_block", "")

    # HMMER specific fields
    hmmer_path = get_value("hmmer_path", "")
    module_name = get_value("module_name", "")
    hmm_file = get_value("hmm_file", "")
    fasta_file = get_value("fasta_file", "")

    # Advanced Job Settings
    priority = get_value("priority", "")
    dependency = get_value("dependency", "")
    exclusive = get_value("exclusive", "None")
    output_path = get_value("output", "")
    error_path = get_value("error", "")
    workdir = workdir_app or get_value("workdir", "")
    email = get_value("email", "")
    
    # Environment & Scheduling
    modules = get_value("modules", "")
    env_vars = get_value("env", "")
    job_array = get_value("array", "")
    nodelist = get_value("nodelist", "")
    source_script = get_value("source", "")
    ulimit_settings = get_value("ulimit", "")

    # Application details are already resolved above
    
    # ===== APPLICATION MAPPING =====

    app_map = {
        # Bioinformatics
        "MUMmer": ("mummer", "nucmer"),
        "HMMER": ("hmmer", "hmmscan"),
        "MEME": ("meme", "meme"),
        "PHYLIP": ("phylip", "phylip"),
        "mpiBLAST": ("blast", "mpiblast"),
        "ClustalW": ("clustalw", "clustalw"),

        # Molecular Dynamics
        "NAMD": ("namd", "namd2"),
        "LAMMPS": ("lammps", "lmp_mpi"),
        "GROMACS": ("gromacs", "gmx_mpi mdrun"),

        # CFD
        "OpenFOAM": ("openfoam", "simpleFoam"),
        "SU2": ("su2", "SU2_CFD"),

        # Quantum Chemistry
        "Quantum-Espresso": ("qe", "pw.x"),
        "Abinit": ("abinit", "abinit"),
        "CP2K": ("cp2k", "cp2k.popt"),
        "NWChem": ("nwchem", "nwchem"),

        # Weather
        "WRF-ARW": ("wrf", "wrf.exe"),
        "WPS": ("wps", "geogrid.exe"),
        "ARWPost": ("wrf", "ARWpost.exe"),
        "RegCM": ("regcm", "regcm"),
        "MOM": ("mom", "mom.exe"),
        "ROMS": ("roms", "roms")
    }
    executable = get_value("executable", "")
    app_command = get_value("app_command", "")
    args = get_value("arguments", "")
    input_files = get_value("input", "")
    file_path = get_value("file") or get_value("input_file") or ""

    # Task distribution
    tasks_per_node = int(get_value("taskspernode") or 1)
    threads_per_task = int(get_value("threadspertask") or 1)
    total_mpi_tasks = get_value("mpi_tasks", "")
    omp_threads = get_value("omp_threads", "")
    
    # Fallback to defaults if specific MPI/OMP fields not set
    final_mpi_tasks = int(total_mpi_tasks) if total_mpi_tasks else (nodes * tasks_per_node)
    final_omp_threads = int(omp_threads) if omp_threads else threads_per_task

    lines = ["#!/bin/bash"]

    if account:
        lines.append(f"#SBATCH -A {account}")

    lines += [
        f"#SBATCH -J {jobname}",
        f"#SBATCH -N {nodes}",
        f"#SBATCH -t {walltime}",
        f"#SBATCH -p {partition}",
        f"#SBATCH -q {qos}"
    ]

    # Add advanced SBATCH params
    if priority:
        lines.append(f"#SBATCH --priority={priority}")
    if dependency:
        lines.append(f"#SBATCH -d {dependency}")
    if exclusive == "Exclusive":
        lines.append("#SBATCH --exclusive")
    
    log_dir = workdir if workdir else "$PWD"
    
    if output_path:
        lines.append(f"#SBATCH -o {output_path}")
    
    else:
        lines.append(f"#SBATCH -o {log_dir}/{jobname}.%j.out")
    if error_path:
        lines.append(f"#SBATCH -e {error_path}")
    else:
        lines.append(f"#SBATCH -e {log_dir}/{jobname}.%j.err")
        
    if workdir:
        lines.append(f"#SBATCH -D {workdir}")
    else:
        lines.append("#SBATCH -D $PWD")
    if email:
        lines.append(f"#SBATCH --mail-user={email}")
        lines.append("#SBATCH --mail-type=ALL")
    if job_array:
        lines.append(f"#SBATCH --array={job_array}")
    if nodelist:
        lines.append(f"#SBATCH --nodelist {nodelist}")

    if memory:
        lines.append(f"#SBATCH --mem={memory}G")

    # Environment setup
    if modules:
        # Support multiple modules
        for mod in modules.split(','):
            lines.append(f"module load {mod.strip()}")

    env_type = get_value("env_type", "")

    if env_type:
        if env_type.lower() == "python":
            lines.append("module load python")
        elif env_type.lower() == "r":
            lines.append("module load R")
        elif env_type.lower() == "matlab":
            lines.append("module load matlab")
    if source_script:
        lines.append(f"source {source_script}")
    if env_vars:
        for ev in env_vars.split(','):
            lines.append(f"export {ev.strip()}")
    if ulimit_settings:
        lines.append(f"ulimit {ulimit_settings}")

    lines.append(f"export OMP_NUM_THREADS={final_omp_threads}")
    lines.append("")

    # Move to working directory (IMPORTANT for all jobs)
    if workdir:
        lines.append(f"cd {workdir}")

    # Determine command to run
    if application == "HMMER":
        # Environment Setup
        if module_name:
            lines.append(f"module load {module_name}")
        if hmmer_path:
            lines.append(f"export PATH={hmmer_path}:$PATH")

        # Working Directory
        if workdir_app:
            lines.append(f"cd {workdir_app}")

        # Command
        if hmm_file and fasta_file:
            lines.append('echo "Running HMMER hmmsearch..."')
            lines.append(f"hmmsearch {hmm_file} {fasta_file}")
        else:
            lines.append('echo "ERROR: Missing HMMER input files"')

    elif application in app_map:
        module_name_app, default_cmd = app_map[application]
        lines.append(f"module load {module_name_app}")
        run_cmd = default_cmd

        # Application-specific command building
        if application == "GROMACS" and input_file:
            run_cmd += f" -s {input_file}"
        elif application == "LAMMPS" and input_file:
            run_cmd += f" < {input_file}"
        elif application == "NAMD" and input_file:
            run_cmd += f" {input_file}"
        elif application == "OpenFOAM":
            # OpenFOAM commands are different, but for now keep default
            pass
        elif application == "WRF-ARW" and input_file:
            # WRF might need namelist.input
            run_cmd += f" {input_file}"

        if arguments:
            run_cmd += f" {arguments}"

    else:
        if app_command:
            run_cmd = app_command
        elif executable:
            run_cmd = executable
        elif file_path:
            run_cmd = file_path
        else:
            # no valid command source
            lines.append('# ERROR: No valid application or command provided')
            run_cmd = ""

    if args and not application:
        run_cmd = (run_cmd + f" {args}").strip() if run_cmd else args
    if input_files and not input_file:
        run_cmd = (run_cmd + f" < {input_files}").strip() if run_cmd else f"< {input_files}"

    lines.append('echo "Running job..."')

    # ================= CUSTOM SCRIPT BLOCK =================
    if script_block:
        lines.append('echo "Running custom user script..."')
        lines.append(script_block)
        return "\n".join(lines)

    # Special handling for HMMER (already handled above)
    if application == "HMMER":
        pass  
    elif run_cmd:
        lines.append(f"echo Running: {run_cmd}")
        # Default use srun if mpiexec not specified
        mpi_launcher = get_value("mpiexec") or "srun"
        lines.append(f"{mpi_launcher} -n {final_mpi_tasks} -c {final_omp_threads} {run_cmd}")
    else:
        lines.append('echo "No application specified, running test job"')
        lines.append("hostname")

    return "\n".join(lines)



def initialize_app_data():
    load_saved_form()
    load_templates()


if __name__ == '__main__':
    initialize_app_data()
    try:
        with app.app_context():
            ensure_db_schema()
    except Exception:
        pass
    app.run(host='0.0.0.0', port=5000, debug=True)





