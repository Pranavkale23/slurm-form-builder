-- Create the database
CREATE DATABASE IF NOT EXISTS form_builder;

-- Use the database
USE form_builder;

-- Create submissions table to store form submissions
CREATE TABLE IF NOT EXISTS form_submissions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    submission_json JSON NOT NULL,
    job_id VARCHAR(100),
    job_name VARCHAR(255),
    application VARCHAR(100),
    status VARCHAR(50),
    partition VARCHAR(100),
    workdir VARCHAR(500),
    input_file VARCHAR(500),
    output_path VARCHAR(500),
    error_path VARCHAR(500),
    script_path VARCHAR(500),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Optional: Create indexes for better performance

CREATE INDEX idx_submissions_created ON form_submissions(created_at DESC);