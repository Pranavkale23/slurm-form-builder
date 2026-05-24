import pymysql

try:
    conn = pymysql.connect(host='localhost', user='root', password='root', db='form_builder')
    cur = conn.cursor()

    cur.execute("""
        CREATE TABLE IF NOT EXISTS form_submissions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            username VARCHAR(255) NOT NULL,
            submission_json JSON NOT NULL,
            job_id VARCHAR(100) NOT NULL,
            job_name VARCHAR(255),
            application VARCHAR(100),
            status VARCHAR(50),
            `partition` VARCHAR(100),
            workdir VARCHAR(500),
            input_file VARCHAR(500),
            output_path VARCHAR(500),
            error_path VARCHAR(500),
            script_path VARCHAR(500),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_username (username),
            INDEX idx_job_id (job_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    """)
    conn.commit()
    print("Table check/update completed successfully")
    conn.close()
except Exception as e:
    print(f"Update failed: {e}")
