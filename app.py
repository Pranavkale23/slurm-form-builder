import os
import io
import csv
import json
import uuid
import getpass
import subprocess
import random
import traceback
import tempfile
import paramiko
from paramiko import SSHClient
from scp import SCPClient
from datetime import datetime

try:
    import pam
except ImportError:
    pam = None

try:
    import ldap3
except ImportError:
    ldap3 = None

import pymysql
pymysql.install_as_MySQLdb()

from functools import wraps
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from flask import Flask, request, jsonify, render_template, make_response, redirect, url_for, session
from flask_mysqldb import MySQL

app = Flask(__name__)
app.secret_key = os.getenv('SECRET_KEY', 'dev-secret-key-change-me')
AUTH_MODE = os.getenv('AUTH_MODE', 'local').lower()

# ================= CONFIG =================

app.config['MYSQL_HOST'] = os.getenv('MYSQL_HOST', 'localhost')
app.config['MYSQL_USER'] = os.getenv('MYSQL_USER', 'root')
app.config['MYSQL_PASSWORD'] = os.getenv('MYSQL_PASSWORD', 'Pranav4@')
app.config['MYSQL_DB'] = os.getenv('MYSQL_DB', 'form_builder')
app.config['MYSQL_CURSORCLASS'] = 'DictCursor'
app.config['UPLOAD_FOLDER'] = 'static/uploads'

UPLOAD_FOLDER = app.config['UPLOAD_FOLDER']
SCRIPT_FOLDER = 'scripts'

# SSH Configuration for HPC connection
SSH_HOST = os.getenv('SSH_HOST', 'localhost')
SSH_PORT = int(os.getenv('SSH_PORT', 22))
SSH_USER = os.getenv('SSH_USER', getpass.getuser())
SSH_KEY_PATH = os.getenv('SSH_KEY_PATH', None)
SSH_PASSWORD = os.getenv('SSH_PASSWORD', None)

os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(SCRIPT_FOLDER, exist_ok=True)

mysql = MySQL(app)


def login_required(view):
    @wraps(view)
    def wrapped_view(*args, **kwargs):
        if 'username' not in session:
            return redirect(url_for('login'))
        return view(*args, **kwargs)
    return wrapped_view


def get_current_username():
    return session.get('username') or os.getenv('USER') or os.getenv('USERNAME') or getpass.getuser()


def ldap_authenticate(username, password):
    if not ldap3:
        return False, 'LDAP support is not installed on this server.'

    ldap_server = os.getenv('LDAP_SERVER', '').strip()
    if not ldap_server:
        return False, 'LDAP server is not configured.'

    use_ssl = os.getenv('LDAP_USE_SSL', 'false').strip().lower() in ('1', 'true', 'yes')
    ldap_port = int(os.getenv('LDAP_PORT', '636' if use_ssl else '389'))
    server = ldap3.Server(ldap_server, port=ldap_port, use_ssl=use_ssl, get_info=ldap3.ALL)

    user_dn_format = os.getenv('LDAP_USER_DN_FORMAT', '').strip()
    bind_dn = None

    if user_dn_format:
        bind_dn = user_dn_format.format(username=username)
    else:
        search_base = os.getenv('LDAP_SEARCH_BASE', '').strip()
        if not search_base:
            return False, 'LDAP search base is not configured.'

        if '@' in username:
            search_filter = os.getenv('LDAP_SEARCH_FILTER', '(mail={username})').format(username=username)
        else:
            search_filter = os.getenv('LDAP_SEARCH_FILTER', '(uid={username})').format(username=username)

        try:
            search_conn = ldap3.Connection(server, auto_bind=True)
            if not search_conn.search(search_base, search_filter, attributes=['dn']):
                search_conn.unbind()
                return False, 'LDAP user not found.'
            if not search_conn.entries:
                search_conn.unbind()
                return False, 'LDAP user not found.'
            bind_dn = str(search_conn.entries[0].entry_dn)
            search_conn.unbind()
        except Exception as e:
            return False, f'LDAP search failed: {e}'

    try:
        bind_conn = ldap3.Connection(server, user=bind_dn, password=password, auto_bind=True)
        if bind_conn.bound:
            bind_conn.unbind()
            return True, bind_dn
        return False, 'Invalid LDAP credentials.'
    except Exception as e:
        return False, str(e)


def get_ssh_client():
    """Create and return an SSH client connection to the HPC server."""
    try:
        client = SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(
            hostname=SSH_HOST,
            port=SSH_PORT,
            username=SSH_USER,
            key_filename=SSH_KEY_PATH,
            password=SSH_PASSWORD
        )
        return client
    except Exception as e:
        print(f"[SSH] Failed to connect: {e}")
        return None


def run_ssh_command(command, client=None):
    """Run a command on the remote HPC server via SSH."""
    close_client = False
    if client is None:
        client = get_ssh_client()
        close_client = True

    if not client:
        return None, "SSH connection failed"

    try:
        stdin, stdout, stderr = client.exec_command(command)
        output = stdout.read().decode('utf-8')
        error = stderr.read().decode('utf-8')
        return output, error
    except Exception as e:
        return None, str(e)
    finally:
        if close_client:
            client.close()


def upload_file_to_hpc(local_path, remote_path, client=None):
    """Upload a file to the HPC server via SCP."""
    close_client = False
    if client is None:
        client = get_ssh_client()
        close_client = True

    if not client:
        return False, "SSH connection failed"

    try:
        with SCPClient(client.get_transport()) as scp:
            scp.put(local_path, remote_path)
        return True, None
    except Exception as e:
        return False, str(e)
    finally:
        if close_client:
            client.close()


def download_file_from_hpc(remote_path, local_path, client=None):
    """Download a file from the HPC server via SCP."""
    close_client = False
    if client is None:
        client = get_ssh_client()
        close_client = True

    if not client:
        return False, "SSH connection failed"

    try:
        with SCPClient(client.get_transport()) as scp:
            scp.get(remote_path, local_path)
        return True, None
    except Exception as e:
        return False, str(e)
    finally:
        if close_client:
            client.close()


def get_slurm_partitions():
    """Get SLURM partitions from the remote HPC server."""
    try:
        output, error = run_ssh_command("sinfo -h -o '%P'")
        if error or not output.strip():
            return []

        partitions = set()
        for line in output.splitlines():
            name = line.strip().replace('*', '').strip()
            if name:
                partitions.add(name)
        return sorted(partitions)
    except Exception as e:
        print(f"[SLURM] Failed to query partitions: {e}")
        return []


def get_slurm_qos():
    """Get SLURM QoS from the remote HPC server."""
    try:
        output, error = run_ssh_command("sacctmgr show qos format=Name -n")
        if error:
            # Try alternative command
            output, error = run_ssh_command("scontrol show qos")
            if error:
                return []

            qos = set()
            for line in output.splitlines():
                for part in line.split():
                    if part.startswith("Name="):
                        qos.add(part.split("=", 1)[1])
            return sorted(qos)

        qos = [line.strip() for line in output.splitlines() if line.strip()]
        return sorted(set(qos))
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
    return session.get('username') or os.getenv('USER') or os.getenv('USERNAME') or getpass.getuser()


def ensure_db_schema():
    try:
        cur = mysql.connection.cursor()

        cur.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(255) NOT NULL UNIQUE,
                email VARCHAR(255) DEFAULT NULL,
                password_hash VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY ux_user_email (email)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)

        # Ensure the email column exists for existing databases
        try:
            cur.execute("ALTER TABLE users ADD COLUMN email VARCHAR(255) DEFAULT NULL")
        except Exception:
            pass
        try:
            cur.execute("CREATE UNIQUE INDEX ux_user_email ON users (email)")
        except Exception:
            pass

        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_templates (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(255) NOT NULL,
                name VARCHAR(255) NOT NULL,
                template_json JSON NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY ux_user_template (username, name)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS saved_forms (
                username VARCHAR(255) NOT NULL PRIMARY KEY,
                form_schema JSON NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)

        cur.execute("""
            CREATE TABLE IF NOT EXISTS form_submissions (
                id INT AUTO_INCREMENT PRIMARY KEY,
                `username` VARCHAR(255) NOT NULL,
                `submission_json` JSON NOT NULL,
                `job_id` VARCHAR(100) NOT NULL,
                `job_name` VARCHAR(255),
                `application` VARCHAR(100),
                `status` VARCHAR(50),
                `partition` VARCHAR(100),
                `workdir` VARCHAR(500),
                `input_file` VARCHAR(500),
                `output_path` VARCHAR(500),
                `error_path` VARCHAR(500),
                `script_path` VARCHAR(500),
                `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_username (`username`),
                INDEX idx_job_id (`job_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)

        cur.close()
        mysql.connection.commit()
    except Exception as e:
        print('[DB SCHEMA] Unable to ensure schema:', e)


# ================= AUTH =================

@app.route('/login', methods=['GET', 'POST'])
def login():
    if 'username' in session:
        return redirect(url_for('builder'))

    error = None
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '')

        if not username or not password:
            error = 'Username and password are required.'
        else:
            if AUTH_MODE == 'pam':
                if not pam:
                    error = 'PAM support is not installed on this server.'
                elif pam.authenticate(username, password):
                    session['username'] = username
                    return redirect(url_for('builder'))
                else:
                    error = 'Invalid cluster username or password.'
            elif AUTH_MODE == 'ldap':
                success, result = ldap_authenticate(username, password)
                if success:
                    session['username'] = username
                    return redirect(url_for('builder'))
                error = result
            else:
                cur = mysql.connection.cursor()
                cur.execute(
                    'SELECT username, password_hash FROM users WHERE username = %s OR email = %s',
                    (username, username)
                )
                row = cur.fetchone()
                cur.close()

                if row and check_password_hash(row['password_hash'], password):
                    session['username'] = row['username']
                    return redirect(url_for('builder'))
                error = 'Invalid username/email or password.'

    return render_template('login.html', error=error, auth_mode=AUTH_MODE)


@app.route('/register', methods=['GET', 'POST'])
def register():
    if AUTH_MODE in ('pam', 'ldap'):
        return redirect(url_for('login'))

    if 'username' in session:
        return redirect(url_for('builder'))

    error = None
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')
        confirm = request.form.get('confirm', '')

        if AUTH_MODE == 'pam':
            error = 'Registration is disabled when using cluster PAM authentication. Use your cluster login instead.'
        elif not username or not email or not password or not confirm:
            error = 'All fields are required.'
        elif password != confirm:
            error = 'Passwords do not match.'
        else:
            cur = mysql.connection.cursor()
            cur.execute('SELECT id FROM users WHERE username = %s OR email = %s', (username, email))
            existing = cur.fetchone()
            if existing:
                error = 'Username or email already exists.'
            else:
                password_hash = generate_password_hash(password)
                cur.execute('INSERT INTO users (username, email, password_hash) VALUES (%s, %s, %s)', (username, email, password_hash))
                mysql.connection.commit()
                session['username'] = username
                cur.close()
                return redirect(url_for('builder'))
            cur.close()

    return render_template('register.html', error=error, auth_mode=AUTH_MODE)


@app.route('/forgot-username', methods=['GET', 'POST'])
def forgot_username():
    if 'username' in session:
        return redirect(url_for('builder'))

    error = None
    username = None
    if request.method == 'POST':
        email = request.form.get('email', '').strip().lower()
        if not email:
            error = 'Please enter your registered email address.'
        else:
            cur = mysql.connection.cursor()
            cur.execute('SELECT username FROM users WHERE email = %s', (email,))
            row = cur.fetchone()
            cur.close()
            if row:
                username = row['username']
            else:
                error = 'No account was found with that email address.'
    return render_template('forgot_username.html', error=error, username=username)


@app.route('/forgot-password', methods=['GET', 'POST'])
def forgot_password():
    if 'username' in session:
        return redirect(url_for('builder'))

    error = None
    success = None
    if request.method == 'POST':
        identifier = request.form.get('identifier', '').strip()
        password = request.form.get('password', '')
        confirm = request.form.get('confirm', '')

        if not identifier or not password or not confirm:
            error = 'All fields are required.'
        elif password != confirm:
            error = 'Passwords do not match.'
        else:
            cur = mysql.connection.cursor()
            cur.execute('SELECT username FROM users WHERE username = %s OR email = %s', (identifier, identifier))
            row = cur.fetchone()
            if not row:
                cur.close()
                error = 'No user found with that username or email.'
            else:
                username = row['username']
                password_hash = generate_password_hash(password)
                cur.execute('UPDATE users SET password_hash = %s WHERE username = %s', (password_hash, username))
                mysql.connection.commit()
                cur.close()
                success = 'Your password has been reset. You can now log in.'
    return render_template('forgot_password.html', error=error, success=success)


@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))


# ================= ROUTES =================

@app.route('/')
@login_required
def builder():
    return render_template('builder.html', username=session.get('username'))


@app.route('/form')
def render_form():
    return render_template('render.html')


# ================= SAVE FORM =================

@app.route('/save', methods=['POST'])
@login_required
def save_form():
    try:
        data = request.get_json()
        if not data or 'fields' not in data:
            return jsonify({'error': 'Invalid schema'}), 400

        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            'INSERT INTO saved_forms (username, form_schema) VALUES (%s, %s) '
            'ON DUPLICATE KEY UPDATE form_schema = VALUES(form_schema), updated_at = NOW()',
            (username, json.dumps(data))
        )
        mysql.connection.commit()
        cur.close()

        return jsonify({'status': 'saved'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/get-form', methods=['GET'])
def get_form():
    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        
        # Try finding form for current user first
        cur.execute('SELECT form_schema FROM saved_forms WHERE username = %s', (username,))
        row = cur.fetchone()
        
        # Fallback: Find the most recently updated form if user's form isn't found
        if not row or not row.get('form_schema'):
            cur.execute('SELECT form_schema FROM saved_forms ORDER BY updated_at DESC LIMIT 1')
            row = cur.fetchone()

        cur.close()

        if not row or not row.get('form_schema'):
            return jsonify({'fields': []}), 404

        form_schema = row['form_schema']
        
        # Robust parsing for JSON column types
        if isinstance(form_schema, str):
            try:
                form_schema = json.loads(form_schema)
            except:
                pass

        return jsonify(form_schema)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/templates', methods=['GET'])
@login_required
def get_templates():
    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute('SELECT name, template_json FROM user_templates WHERE username = %s ORDER BY updated_at DESC', (username,))
        rows = cur.fetchall()
        cur.close()

        templates = []
        for row in rows:
            template_json = row['template_json']
            if isinstance(template_json, str):
                template_json = json.loads(template_json)
            templates.append({
                'name': row['name'],
                'schema': template_json
            })

        return jsonify(templates)
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/templates', methods=['POST'])
@login_required
def save_template():
    try:
        data = request.get_json()
        if not data or 'name' not in data or 'schema' not in data:
            return jsonify({'error': 'Invalid template data'}), 400

        username = get_current_username()
        name = data['name']
        schema_json = json.dumps(data['schema'])

        cur = mysql.connection.cursor()
        cur.execute('SELECT id FROM user_templates WHERE username = %s AND name = %s', (username, name))
        existing = cur.fetchone()

        if existing:
            cur.execute(
                'UPDATE user_templates SET template_json = %s, updated_at = NOW() WHERE id = %s',
                (schema_json, existing['id'])
            )
        else:
            cur.execute(
                'INSERT INTO user_templates (username, name, template_json) VALUES (%s, %s, %s)',
                (username, name, schema_json)
            )

        mysql.connection.commit()
        cur.close()

        return jsonify({'status': 'saved', 'template': {'name': name, 'schema': data['schema']}})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/templates/rename', methods=['POST'])
@login_required
def rename_template():
    try:
        data = request.get_json()
        if not data or 'old_name' not in data or 'new_name' not in data:
            return jsonify({'error': 'Invalid rename request'}), 400

        username = get_current_username()
        old_name = data['old_name']
        new_name = data['new_name']

        if old_name == new_name:
            return jsonify({'status': 'no_change'})

        cur = mysql.connection.cursor()
        cur.execute('SELECT id FROM user_templates WHERE username = %s AND name = %s', (username, old_name))
        existing = cur.fetchone()
        if not existing:
            cur.close()
            return jsonify({'error': 'Template not found'}), 404

        cur.execute('SELECT id FROM user_templates WHERE username = %s AND name = %s', (username, new_name))
        duplicate = cur.fetchone()
        if duplicate:
            cur.close()
            return jsonify({'error': 'Target template name already exists'}), 400

        cur.execute('UPDATE user_templates SET name = %s, updated_at = NOW() WHERE id = %s', (new_name, existing['id']))
        mysql.connection.commit()
        cur.close()

        return jsonify({'status': 'renamed', 'template': {'name': new_name}})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/templates/delete', methods=['POST'])
@login_required
def delete_template():
    try:
        data = request.get_json()
        if not data or 'name' not in data:
            return jsonify({'error': 'Invalid delete request'}), 400

        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute('DELETE FROM user_templates WHERE username = %s AND name = %s', (username, data['name']))
        mysql.connection.commit()
        cur.close()

        return jsonify({'status': 'deleted'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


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
        uploaded_files = {}
        for key in request.files:
            file = request.files[key]
            if file and file.filename:
                filename = secure_filename(file.filename)
                unique_filename = f"{uuid.uuid4().hex}_{filename}"

                # Save locally first
                local_filepath = os.path.join(app.config['UPLOAD_FOLDER'], unique_filename)
                file.save(local_filepath)

                # Upload to HPC server
                remote_filepath = f"/tmp/{unique_filename}"
                success, error = upload_file_to_hpc(local_filepath, remote_filepath)
                if success:
                    data[key] = remote_filepath
                    uploaded_files[key] = remote_filepath
                else:
                    print(f"Failed to upload {key} to HPC: {error}")
                    data[key] = f"/{local_filepath.replace(os.sep, '/')}"  # fallback to local path

        cleaned_data = {k: v for k, v in data.items() if v not in ("", None)}

        print("FORM DATA:", cleaned_data)

        # ===== GENERATE SCRIPT =====
        script_content, actual_output_path, actual_error_path = generate_script(cleaned_data)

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

            # Upload script to HPC server
            remote_script_path = f"/tmp/{script_name}"
            success, error = upload_file_to_hpc(script_path, remote_script_path)
            if not success:
                return jsonify({
                    "error": "Failed to upload script to HPC server",
                    "details": error
                }), 500

            # Submit job on HPC server
            output, error = run_ssh_command(f"sbatch {remote_script_path}")

            print("SSH SBATCH STDOUT:", output)
            print("SSH SBATCH STDERR:", error)

            if error and not output.strip():
                return jsonify({
                    "error": "Job submission failed",
                    "details": error
                }), 500

            output = output.strip()

            if "Submitted batch job" in output:
                job_id = output.split()[-1]
            else:
                return jsonify({
                    "error": "Job ID extraction failed",
                    "output": output
                }), 500

            # Clean up remote script
            run_ssh_command(f"rm {remote_script_path}")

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
        output_path = actual_output_path
        error_path = actual_error_path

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
            "message": output,
            "script": script_content
        })

    except Exception as e:
        print("[SUBMIT ERROR]", str(e))
        traceback.print_exc()
        return jsonify({"error": str(e), "trace": traceback.format_exc()}), 500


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
@login_required
def get_submissions():
    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            "SELECT submission_json, created_at FROM form_submissions WHERE username = %s ORDER BY created_at DESC",
            (username,)
        )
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
@login_required
def export_csv():
    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            "SELECT submission_json FROM form_submissions WHERE username = %s ORDER BY created_at DESC",
            (username,)
        )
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
@login_required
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
            # Use SSH to run squeue on the remote HPC server
            output, error = run_ssh_command(f"squeue -h -u {username} -o '%i|%j|%P|%l|%L|%S|%T'")
            if output:
                for line in output.strip().splitlines():
                    if not line.strip():
                        continue
                    parts = line.split("|")
                    if len(parts) < 7:
                        continue
                    job_id, name, partition, timelimit, timeleft, start_time, state = parts[:7]
                    job_id = job_id.strip()
                    meta = job_meta.get(job_id, {})
                    status = state.strip() or 'RUNNING'
                    
                    # Get basic resource usage for running jobs
                    resource_info = {}
                    try:
                        usage_output, usage_error = run_ssh_command(f"sacct -j {job_id} --format=Elapsed,MaxRSS,AllocTRES -P -n | tail -1")
                        if usage_output:
                            usage_parts = usage_output.strip().split('|')
                            if len(usage_parts) >= 3:
                                resource_info = {
                                    'elapsed': usage_parts[0].strip(),
                                    'max_rss': usage_parts[1].strip(),
                                    'allocated_tres': usage_parts[2].strip()
                                }
                    except Exception:
                        pass
                    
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
                        "details_available": True,
                        "resource_usage": resource_info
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
@login_required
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
                # Use SSH to run squeue on the remote HPC server for current status
                output, error = run_ssh_command(f"squeue -h -j {job_id} -o '%T|%S|%R|%N'")
                if output:
                    for line in output.strip().splitlines():
                        parts = [part.strip() for part in line.split("|")]
                        if len(parts) >= 4:
                            state, start_time, reason, nodes = parts[0], parts[1], parts[2], parts[3]
                            if state:
                                details['status'] = state
                                details['timeline'].append({"state": state, "time": start_time or 'N/A'})
                                if reason and reason != 'None':
                                    details['reason'] = reason
                                if nodes and nodes != 'None':
                                    details['nodes'] = nodes
            except Exception:
                pass

            try:
                # Use SSH to run sacct on the remote HPC server for detailed usage
                output, error = run_ssh_command(f"sacct -j {job_id} --format=JobID,State,Elapsed,MaxRSS,AllocTRES%50,CPUTime,MaxVMSize,Submit,Start,End -P")
                if output:
                    usage_lines = output.strip().splitlines()
                    if len(usage_lines) > 1:
                        # Parse the header and data
                        header = usage_lines[0].split('|')
                        data_lines = usage_lines[1:]
                        
                        parsed_usage = []
                        for line in data_lines:
                            if line.strip():
                                values = line.split('|')
                                if len(values) >= len(header):
                                    usage_dict = {}
                                    for i, col in enumerate(header):
                                        if i < len(values):
                                            usage_dict[col.strip()] = values[i].strip()
                                    parsed_usage.append(usage_dict)
                        
                        details['usage'] = parsed_usage
                        
                        # Extract key metrics for easy display
                        if parsed_usage:
                            latest_usage = parsed_usage[-1]  # Get the most recent/complete entry
                            details['resource_usage'] = {
                                'elapsed_time': latest_usage.get('Elapsed', 'N/A'),
                                'cpu_time': latest_usage.get('CPUTime', 'N/A'),
                                'max_rss': latest_usage.get('MaxRSS', 'N/A'),
                                'max_vm_size': latest_usage.get('MaxVMSize', 'N/A'),
                                'allocated_tres': latest_usage.get('AllocTRES', 'N/A'),
                                'submit_time': latest_usage.get('Submit', 'N/A'),
                                'start_time': latest_usage.get('Start', 'N/A'),
                                'end_time': latest_usage.get('End', 'N/A')
                            }
            except Exception as e:
                print(f"Error getting usage data: {e}")
                pass

        return jsonify(details)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/cancel-job', methods=['POST'])
@login_required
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

    # Use SSH to run scancel on the remote HPC server
    output, error = run_ssh_command(f"scancel {job_id}")
    if error:
        return jsonify({"error": error or 'Failed to cancel job'}), 500

    try:
        cur = mysql.connection.cursor()
        cur.execute("UPDATE form_submissions SET status = %s WHERE job_id = %s AND `username` = %s", ('CANCELLED', job_id, username))
        mysql.connection.commit()
        cur.close()
    except Exception:
        pass

    return jsonify({"status": "cancelled", "job_id": job_id})


@app.route('/job-status/<job_id>', methods=['GET'])
@login_required
def get_job_status(job_id):
    """Get real-time status and resource usage for a specific job."""
    if not job_id:
        return jsonify({"error": "Missing job_id"}), 400

    try:
        username = get_current_username()
        
        # Check if user owns this job
        cur = mysql.connection.cursor()
        cur.execute("SELECT job_id FROM form_submissions WHERE job_id = %s AND username = %s", (job_id, username))
        if not cur.fetchone():
            cur.close()
            return jsonify({"error": "Job not found or access denied"}), 404
        cur.close()

        status_info = {
            "job_id": job_id,
            "status": "UNKNOWN",
            "resource_usage": {},
            "last_updated": None
        }

        if os.name != 'nt':
            try:
                # Get current job status
                output, error = run_ssh_command(f"squeue -h -j {job_id} -o '%T|%S|%R|%N|%l|%L'")
                if output and not error:
                    parts = [part.strip() for part in output.strip().split("|")]
                    if len(parts) >= 6:
                        status_info.update({
                            "status": parts[0] or "UNKNOWN",
                            "start_time": parts[1] or None,
                            "reason": parts[2] or None,
                            "nodes": parts[3] or None,
                            "time_limit": parts[4] or None,
                            "time_left": parts[5] or None
                        })
                else:
                    # Job might be completed, check sacct
                    output, error = run_ssh_command(f"sacct -j {job_id} --format=State,End -P -n | head -1")
                    if output:
                        parts = output.strip().split('|')
                        if len(parts) >= 2:
                            status_info["status"] = parts[0].strip()
                            status_info["end_time"] = parts[1].strip() if parts[1].strip() != 'Unknown' else None

                # Get resource usage
                usage_output, usage_error = run_ssh_command(f"sacct -j {job_id} --format=Elapsed,MaxRSS,AllocTRES,CPUTime,MaxVMSize -P -n | tail -1")
                if usage_output:
                    usage_parts = usage_output.strip().split('|')
                    if len(usage_parts) >= 5:
                        status_info["resource_usage"] = {
                            "elapsed_time": usage_parts[0].strip(),
                            "max_rss": usage_parts[1].strip(),
                            "allocated_tres": usage_parts[2].strip(),
                            "cpu_time": usage_parts[3].strip(),
                            "max_vm_size": usage_parts[4].strip()
                        }

                status_info["last_updated"] = str(datetime.now())

            except Exception as e:
                print(f"Error getting job status: {e}")
                status_info["error"] = str(e)

        return jsonify(status_info)

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/download-output', methods=['GET'])
@login_required
def download_output():
    job_id = request.args.get('job_id')
    file_type = request.args.get('type', 'output')  # 'output' or 'error'

    if not job_id:
        return jsonify({"error": "Missing job_id"}), 400

    try:
        username = get_current_username()
        cur = mysql.connection.cursor()
        cur.execute(
            "SELECT `output_path`, `error_path` FROM form_submissions WHERE `job_id` = %s AND `username` = %s",
            (job_id, username)
        )
        row = cur.fetchone()
        cur.close()

        if not row:
            return jsonify({"error": "Job not found"}), 404

        file_path = row['output_path'] if file_type == 'output' else row['error_path']
        if not file_path:
            return jsonify({"error": f"No {file_type} file path found"}), 404

        # Download file from HPC server to a local temporary file
        with tempfile.NamedTemporaryFile(delete=False, prefix=f"job_{job_id}_{file_type}_", suffix=".txt") as tmp:
            local_temp_path = tmp.name

        success, error = download_file_from_hpc(file_path, local_temp_path)
        if not success:
            try:
                os.remove(local_temp_path)
            except Exception:
                pass
            return jsonify({"error": f"Failed to download file: {error}"}), 500

        # Read and return the file content
        with open(local_temp_path, 'r', encoding='utf-8', errors='replace') as f:
            content = f.read()

        # Clean up temp file
        try:
            os.remove(local_temp_path)
        except Exception:
            pass

        response = make_response(content)
        response.headers["Content-Disposition"] = f"attachment; filename=job_{job_id}_{file_type}.txt"
        response.headers["Content-Type"] = "text/plain"

        return response

    except Exception as e:
        return jsonify({"error": str(e)}), 500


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

        script_content, _, _ = generate_script(data)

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
    
    if output_path:
        lines.append(f"#SBATCH -o {output_path}")
        actual_output = output_path
    else:
        lines.append(f"#SBATCH -o {jobname}.%j.out")
        actual_output = f"{jobname}.%j.out"

    if error_path:
        lines.append(f"#SBATCH -e {error_path}")
        actual_error = error_path
    else:
        lines.append(f"#SBATCH -e {jobname}.%j.err")
        actual_error = f"{jobname}.%j.err"

    if workdir:
        lines.append(f"#SBATCH -D {workdir}")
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
    else:
        lines.append('cd "$SLURM_SUBMIT_DIR"')

    # Determine command to run
    if application == "HMMER":
        # Environment Setup
        if module_name:
            lines.append(f"module load {module_name}")
        else:
            lines.append("module load hmmer")

        if hmmer_path:
            lines.append(f"export PATH={hmmer_path}:$PATH")

        # Working Directory for application-level scripts
        if workdir_app:
            lines.append(f"cd {workdir_app}")

        alignment_file = get_value("alignment_file", "")
        output_hmm = get_value("output_hmm", "") or (hmm_file if hmm_file else "")
        hmm_status = get_value("hmm_status", "")
        hmm_algorithm = get_value("hmm_algorithm", "")
        sequence_database = get_value("sequence_database", "")
        evalue = get_value("evalue", "")
        bit_score = get_value("bit_score", "")
        log_file = get_value("log_file", "")

        # If provided by user, use output path as the HMM file destination
        if not output_hmm and alignment_file:
            output_hmm = os.path.basename(alignment_file).replace('.sto', '.hmm')

        if alignment_file and output_hmm:
            lines.append('echo "Running HMMER hmmbuild..."')
            hmmbuild_opts = f"{hmm_algorithm}" if hmm_algorithm and hmm_algorithm.lower() != 'none' else ""
            hmmbuild_cmd = f"hmmbuild {hmmbuild_opts} {output_hmm} {alignment_file}".strip()
            lines.append(f"echo Running: {hmmbuild_cmd}")
            lines.append(hmmbuild_cmd)
            if hmm_status:
                lines.append(f"echo HMM status: {hmm_status}")
        else:
            lines.append('echo "ERROR: Missing alignment or output HMM file for hmmbuild"')

        if sequence_database and output_hmm:
            lines.append('echo "Running HMMER hmmsearch..."')
            hmmsearch_cmd = "hmmsearch"
            if evalue:
                hmmsearch_cmd += f" --E {evalue}"
            if bit_score:
                hmmsearch_cmd += f" --T {bit_score}"
            if log_file:
                hmmsearch_cmd += f" --tblout {log_file}"
            hmmsearch_cmd += f" {output_hmm} {sequence_database}"
            lines.append(f"echo Running: {hmmsearch_cmd}")
            lines.append(hmmsearch_cmd)

        # Return here to avoid generic application fallback
        return "\n".join(lines), actual_output, actual_error

    elif application == "MEME":
        lines.append("module load meme")

        # Support both old and new field names
        sequence_file = get_value("upload_file") or get_value("sequence_file", "")
        neg_file = get_value("neg_file", "")
        bg_model = get_value("bg_model", "")
        output_file = get_value("output_file", "meme.out")
        params = get_value("parameters", "")
        processors = get_value("processors", "1")
        
        if sequence_file:
            meme_cmd = "meme"
            if neg_file:
                meme_cmd += f" -neg {neg_file}"
            if bg_model:
                meme_cmd += f" -bg {bg_model}"
            
            # MEME -oc creates output directory if needed, -o overwrites it. 
            # We'll use -oc for better output handling.
            if output_file:
                meme_cmd += f" -oc {output_file}"
            
            meme_cmd += f" {sequence_file} {params}"
            lines.append(f"echo Running: {meme_cmd}")
            lines.append(f"srun -n {processors} {meme_cmd}")
        else:
            lines.append('echo "ERROR: Sequence file is required for MEME"')

        return "\n".join(lines), actual_output, actual_error

    elif application == "RNA":
        lines.append("module load rna-tools") # Placeholder for RNA module

        sequence_file = get_value("upload_file") or get_value("sequence_file", "")
        params = get_value("parameters", "")
        processors = get_value("processors", "1")
        
        if sequence_file:
            # Placeholder command for RNA application
            rna_cmd = f"rna_process {sequence_file} {params}"
            lines.append(f"echo Running RNA simulation/process: {rna_cmd}")
            lines.append(f"srun -n {processors} {rna_cmd}")
        else:
            lines.append('echo "ERROR: RNA sequence file is required"')

        return "\n".join(lines), actual_output, actual_error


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
        return "\n".join(lines), actual_output, actual_error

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

    return "\n".join(lines), actual_output, actual_error



if __name__ == '__main__':
    try:
        with app.app_context():
            ensure_db_schema()
    except Exception:
        pass
    app.run(host='0.0.0.0', port=5000, debug=True)





