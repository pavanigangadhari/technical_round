CREATE TABLE candidates (
    candidate_id INT AUTO_INCREMENT PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    resume_url TEXT,
    resume_text TEXT,
    captured_photo LONGTEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE interview_sessions (
    session_id INT AUTO_INCREMENT PRIMARY KEY,
    candidate_id INT NOT NULL,
    status ENUM('in_progress', 'completed', 'disqualified') DEFAULT 'in_progress',
    warning_count INT DEFAULT 0,
    disqualification_reason VARCHAR(255),
    recorded_video_url LONGTEXT,
    started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP NULL,
    FOREIGN KEY (candidate_id) REFERENCES candidates(candidate_id) ON DELETE CASCADE
);

CREATE TABLE interview_questions (
    question_id INT AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    question_order INT NOT NULL,
    prompt_text TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES interview_sessions(session_id) ON DELETE CASCADE
);

CREATE TABLE proctoring_warnings (
    warning_id INT AUTO_INCREMENT PRIMARY KEY,
    session_id INT NOT NULL,
    warning_number INT NOT NULL,
    reason VARCHAR(255) NOT NULL,
    triggered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES interview_sessions(session_id) ON DELETE CASCADE
);