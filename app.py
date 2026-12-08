import os
import base64
import uuid
from datetime import datetime
from flask import Flask, request, jsonify, render_template
from flask_cors import CORS
import mysql.connector

app = Flask(__name__, static_folder='.', static_url_path='', template_folder='.')
CORS(app)

# Folder to save uploaded photos and recorded videos
UPLOAD_FOLDER = os.path.join('static', 'uploads')
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

# Database configuration (Update with your MySQL credentials)
DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': 'your_password',
    'database': 'ai_interview_db'
}

def get_db_connection():
    return mysql.connector.connect(**DB_CONFIG)

def save_base64_file(data_url, prefix, extension):
    """Decodes a Base64 data URL from JS and saves it as a file, returning the file path."""
    if not data_url or ',' not in data_url:
        return None
    header, encoded = data_url.split(',', 1)
    file_bytes = base64.b64decode(encoded)
    filename = f"{prefix}_{uuid.uuid4().hex}.{extension}"
    filepath = os.path.join(UPLOAD_FOLDER, filename)
    with open(filepath, 'wb') as f:
        f.write(file_bytes)
    return filepath

# --- ROUTES ---

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/start-interview', methods=['POST'])
def start_interview():
    data = request.json
    name = data.get('name', 'Candidate')
    email = data.get('email')
    resume_url = data.get('resumeUrl', '')
    resume_text = data.get('resumeText', '')
    captured_photo_b64 = data.get('capturedPhoto', '')

    photo_path = save_base64_file(captured_photo_b64, 'photo', 'jpg')

    conn = get_db_connection()
    cursor = conn.cursor()

    try:
        # Insert or update candidate
        cursor.execute("""
            INSERT INTO candidates (full_name, email, resume_url, resume_text, captured_photo)
            VALUES (%s, %s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE
                full_name = VALUES(full_name),
                resume_url = VALUES(resume_url),
                resume_text = VALUES(resume_text),
                captured_photo = VALUES(captured_photo)
        """, (name, email, resume_url, resume_text, photo_path))

        cursor.execute("SELECT candidate_id FROM candidates WHERE email = %s", (email,))
        candidate_id = cursor.fetchone()[0]

        # Create a new interview session
        cursor.execute("""
            INSERT INTO interview_sessions (candidate_id, status)
            VALUES (%s, 'in_progress')
        """, (candidate_id,))
        session_id = cursor.lastrowid

        # Generate resume-based questions on the backend
        text_lower = resume_text.lower()
        questions = ["Tell me about yourself and walk me through your background."]

        if any(k in text_lower for k in ["react", "javascript", "web"]):
            questions.append("I noticed web development and React on your resume. How do you approach state management and UI performance optimization?")
        if any(k in text_lower for k in ["python", "api", "backend"]):
            questions.append("Based on your backend experience, how do you handle scalable API design and database query optimization?")
        if len(questions) == 1:
            questions.append("Looking at your resume, what is the most challenging technical project you have built, and what was your role in it?")

        questions.append("Why are you interested in this position, and how does your past project experience make you a fit?")

        # Save questions to SQL
        for idx, q_text in enumerate(questions, start=1):
            cursor.execute("""
                INSERT INTO interview_questions (session_id, question_order, prompt_text)
                VALUES (%s, %s, %s)
            """, (session_id, idx, q_text))

        conn.commit()
        return jsonify({
            "session_id": session_id,
            "candidate_id": candidate_id,
            "questions": [{"prompt": q} for q in questions]
        }), 201

    except Exception as e:
        conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/log-warning', methods=['POST'])
def log_warning():
    data = request.json
    session_id = data.get('session_id')
    warning_number = data.get('warning_number')
    reason = data.get('reason')

    conn = get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("""
            INSERT INTO proctoring_warnings (session_id, warning_number, reason)
            VALUES (%s, %s, %s)
        """, (session_id, warning_number, reason))

        cursor.execute("""
            UPDATE interview_sessions
            SET warning_count = %s
            WHERE session_id = %s
        """, (warning_number, session_id))

        conn.commit()
        return jsonify({"status": "logged"}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        cursor.close()
        conn.close()

@app.route('/api/complete-interview', methods=['POST'])
def complete_interview():
    data = request.json
    session_id = data.get('session_id')
    status = data.get('status', 'completed')  # 'completed' or 'disqualified'
    disqualification_reason = data.get('disqualification_reason', None)
    recorded_video_b64 = data.get('recordedVideoUrl', '')

    video_path = save_base64_file(recorded_video_b64, 'recording', 'webm')

    conn = get_db_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("""
            UPDATE interview_sessions
            SET status = %s,
                disqualification_reason = %s,
                recorded_video_url = %s,
                completed_at = %s
            WHERE session_id = %s
        """, (status, disqualification_reason, video_path, datetime.now(), session_id))

        conn.commit()
        return jsonify({"status": "saved", "video_path": video_path}), 200
    except Exception as e:
        conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        cursor.close()
        conn.close()

if __name__ == '__main__':
    app.run(debug=True, port=5000)