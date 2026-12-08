const QUESTION_TIME_LIMIT = 120;
const MAX_WARNINGS = 3;

let currentQ = 0;
let isInterviewActive = false;
let mediaStream = null;
let mediaRecorder = null;
let recordedChunks = [];
let warningCount = 0;
let lastWarningTime = 0;
let faceMeshCamera = null;
let offCenterGazeFrames = 0;
let questionCountdown = null;
let timeRemainingSeconds = QUESTION_TIME_LIMIT;
let isSubmitting = false;
let activeRecognition = null;
let currentSessionId = null;

// Registered Candidate Data
let candidateData = {
    name: "Pavani",
    email: "pavani@example.com",
    resumeUrl: "",
    resumeText: "Experienced JavaScript, React, and Python developer with a strong background in web optimization, state management, and building REST APIs.",
    capturedPhoto: "",
    recordedVideoUrl: ""
};

let questions = [
    { prompt: "Tell me about yourself and walk me through your background." }
];

function byId(id) { return document.getElementById(id); }

// Load candidate name from URL (?name=Pavani), localStorage, or sessionStorage
function loadCandidateDetails() {
    const urlParams = new URLSearchParams(window.location.search);
    const paramName = urlParams.get('name');
    const paramEmail = urlParams.get('email');

    const rawSaved = localStorage.getItem("active_candidate") || sessionStorage.getItem("active_candidate");
    if (rawSaved) {
        try {
            const parsed = JSON.parse(rawSaved);
            if (parsed.full_name && !parsed.name) parsed.name = parsed.full_name;
            candidateData = { ...candidateData, ...parsed };
        } catch (e) {}
    }

    if (paramName && paramName.trim() !== "") candidateData.name = paramName.trim();
    if (paramEmail && paramEmail.trim() !== "") candidateData.email = paramEmail.trim();

    if (byId('candidateDisplayName')) byId('candidateDisplayName').innerText = candidateData.name;
    if (byId('badgeCandidateName')) byId('badgeCandidateName').innerText = candidateData.name;
}

document.addEventListener("DOMContentLoaded", loadCandidateDetails);
window.onload = loadCandidateDetails;

if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
}

function startVideoRecording() {
    recordedChunks = [];
    if (!mediaStream) return;
    let options = { mimeType: 'video/webm;codecs=vp8,opus' };
    if (!MediaRecorder.isTypeSupported(options.mimeType)) {
        options = { mimeType: 'video/webm' };
    }
    try {
        mediaRecorder = new MediaRecorder(mediaStream, options);
        mediaRecorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) recordedChunks.push(event.data);
        };
        mediaRecorder.start(1000);
    } catch (e) {
        console.error("MediaRecorder failed:", e);
    }
}

function stopCameraStream() {
    if (mediaStream) {
        mediaStream.getTracks().forEach(track => {
            try { track.stop(); } catch (e) {}
        });
        mediaStream = null;
    }
    const liveVideo = byId('webcam');
    if (liveVideo) liveVideo.srcObject = null;
    const setupVideo = byId('setupWebcam');
    if (setupVideo) setupVideo.srcObject = null;
}

function stopVoiceRecognition() {
    if (activeRecognition) {
        try {
            activeRecognition.onend = null;
            activeRecognition.onerror = null;
            activeRecognition.onresult = null;
            activeRecognition.stop();
        } catch (e) {}
        activeRecognition = null;
    }
}

function generateResumeBasedQuestions(resumeText) {
    const text = (resumeText || "").toLowerCase();
    const dynamicQuestions = [];

    if (text.includes("react") || text.includes("javascript") || text.includes("web")) {
        dynamicQuestions.push("I noticed web development and React on your resume. How do you approach state management and UI performance optimization?");
    }
    if (text.includes("python") || text.includes("api") || text.includes("backend")) {
        dynamicQuestions.push("Based on your backend experience, how do you handle scalable API design and database query optimization?");
    }
    if (dynamicQuestions.length === 0) {
        dynamicQuestions.push("Looking at your resume, what is the most challenging technical project you have built, and what was your role in it?");
    }

    dynamicQuestions.push("Why are you interested in this position, and how does your past project experience make you a fit?");
    return dynamicQuestions;
}

async function goToCaptureScreen() {
    byId('welcomeScreen').style.display = 'none';
    byId('captureScreen').style.display = 'flex';
    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: true
        });
        byId('setupWebcam').srcObject = mediaStream;
    } catch (err) {
        alert("Camera & microphone access are required.");
    }
}

function enterFullScreen() {
    const elem = document.documentElement;
    if (elem.requestFullscreen) elem.requestFullscreen().catch(() => {});
}

function exitFullScreenSafely() {
    if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    }
}

function setupFullscreenListener() {
    document.addEventListener("fullscreenchange", () => {
        if (!document.fullscreenElement && isInterviewActive && !isSubmitting) {
            triggerIntegrityWarning("Exiting full-screen mode is prohibited!");
            enterFullScreen();
        }
    });
}

function capturePhoto() {
    const video = byId('setupWebcam');
    const canvas = byId('photoCanvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const photoDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    candidateData.capturedPhoto = photoDataUrl;
    byId('candidateCapturedPhoto').src = photoDataUrl;
}

function speakAIQuestion(text, onComplete) {
    if (isSubmitting) return;

    // Pause voice recognition while AI is speaking so AI doesn't hear itself
    stopVoiceRecognition();

    if (!('speechSynthesis' in window)) {
        if (onComplete) onComplete();
        return;
    }

    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find(v => v.lang.includes('en-IN')) || voices.find(v => v.lang.includes('en'));
    if (preferredVoice) utterance.voice = preferredVoice;

    utterance.lang = 'en-IN';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    let callbackCalled = false;
    const safeComplete = () => {
        if (!callbackCalled) {
            callbackCalled = true;
            clearTimeout(fallbackTimer);
            clearInterval(keepAlive);
            if (!isSubmitting && onComplete) onComplete();
        }
    };

    utterance.onend = safeComplete;
    utterance.onerror = safeComplete;

    const estimatedDurationMs = Math.max(5000, text.length * 85);
    const fallbackTimer = setTimeout(safeComplete, estimatedDurationMs);

    const keepAlive = setInterval(() => {
        if (window.speechSynthesis.speaking && !isSubmitting) {
            window.speechSynthesis.resume();
        } else {
            clearInterval(keepAlive);
        }
    }, 3000);

    window.speechSynthesis.speak(utterance);
}

// Listen for candidate confirmation in any language before Question 1
function waitForCandidateConfirmation(onConfirmed) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        setTimeout(() => { if (!isSubmitting) onConfirmed(); }, 3000);
        return;
    }

    stopVoiceRecognition();
    const recognition = new SpeechRecognition();
    activeRecognition = recognition;
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;

    let confirmed = false;

    const proceedWithDelay = () => {
        if (!confirmed && !isSubmitting) {
            confirmed = true;
            clearTimeout(autoStartTimeout);
            stopVoiceRecognition();
            setTimeout(() => { if (!isSubmitting) onConfirmed(); }, 2000);
        }
    };

    recognition.onresult = (event) => {
        let heardSpeech = "";
        for (let i = 0; i < event.results[0].length; i++) {
            heardSpeech += " " + event.results[0][i].transcript.toLowerCase();
        }
        if (heardSpeech.trim().length > 0) {
            proceedWithDelay();
        }
    };

    recognition.onerror = () => {
        setTimeout(proceedWithDelay, 2000);
    };

    recognition.onend = () => {
        if (!confirmed && isInterviewActive && !isSubmitting) {
            try { recognition.start(); } catch (e) { proceedWithDelay(); }
        }
    };

    const autoStartTimeout = setTimeout(proceedWithDelay, 7000);

    try {
        recognition.start();
    } catch (e) {
        proceedWithDelay();
    }
}

// Listen during questions for voice commands like "repeat" or "next"
function listenForQuestionCommands() {
    if (!isInterviewActive || isSubmitting) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    stopVoiceRecognition();
    const recognition = new SpeechRecognition();
    activeRecognition = recognition;
    recognition.lang = 'en-IN';
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
        if (!isInterviewActive || isSubmitting) return;
        const lastResultIndex = event.results.length - 1;
        const transcript = event.results[lastResultIndex][0].transcript.toLowerCase().trim();

        // Check if candidate asked to repeat the question (English, Telugu, Hindi)
        if (
            transcript.includes("repeat") ||
            transcript.includes("again") ||
            transcript.includes("pardon") ||
            transcript.includes("malli") ||
            transcript.includes("dobara")
        ) {
            clearInterval(questionCountdown);
            stopVoiceRecognition();
            presentQuestion(currentQ, true);
            return;
        }

        // Check if candidate finished answering and wants the next question
        if (
            transcript.includes("next question") ||
            transcript.includes("move to next") ||
            transcript.includes("completed my answer")
        ) {
            clearInterval(questionCountdown);
            stopVoiceRecognition();
            presentQuestion(currentQ + 1);
        }
    };

    recognition.onerror = () => {};

    recognition.onend = () => {
        if (isInterviewActive && !isSubmitting && !window.speechSynthesis.speaking) {
            try { recognition.start(); } catch (e) {}
        }
    };

    try {
        recognition.start();
    } catch (e) {}
}

async function captureAndStart() {
    isSubmitting = false;

    questions = [
        { prompt: "Tell me about yourself and walk me through your background." }
    ];
    const resumeQuestions = generateResumeBasedQuestions(candidateData.resumeText);
    resumeQuestions.forEach(qPrompt => questions.push({ prompt: qPrompt }));

    capturePhoto();
    byId('captureScreen').style.display = 'none';
    byId('interviewScreen').style.display = 'block';
    byId('badgeCandidateName').innerText = candidateData.name;
    
    enterFullScreen();
    setupFullscreenListener();

    const liveVideo = byId('webcam');
    liveVideo.srcObject = mediaStream;

    isInterviewActive = true;
    startVideoRecording();
    initEyeContactTracking(liveVideo);

    // Optional: Register session on Flask backend if running
    fetch('/api/start-interview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(candidateData)
    })
    .then(res => res.json())
    .then(data => { if (data.session_id) currentSessionId = data.session_id; })
    .catch(() => {});

    const greetingText = `Hello ${candidateData.name}, welcome to your AI interview. You can speak in any language, and say repeat anytime if you want me to repeat a question. Can we start the interview?`;

    speakAIQuestion(greetingText, () => {
        waitForCandidateConfirmation(() => {
            presentQuestion(0);
        });
    });
}

function presentQuestion(index, isRepeat = false) {
    if (!isInterviewActive || isSubmitting) return;

    if (index >= questions.length) {
        finishInterview();
        return;
    }

    currentQ = index;
    const prefix = isRepeat ? `Sure, repeating Question ${currentQ + 1}.` : `Question ${currentQ + 1}.`;
    const promptText = `${prefix} ${questions[currentQ].prompt}`;

    byId('warningBanner').style.display = 'none';

    speakAIQuestion(promptText, () => {
        setTimeout(() => {
            if (isInterviewActive && !isSubmitting) {
                startQuestionTimer();
                listenForQuestionCommands();
            }
        }, 1200);
    });
}

function startQuestionTimer() {
    clearInterval(questionCountdown);
    timeRemainingSeconds = QUESTION_TIME_LIMIT;
    updateTimerDisplay();

    questionCountdown = setInterval(() => {
        if (!isInterviewActive || isSubmitting) {
            clearInterval(questionCountdown);
            return;
        }
        timeRemainingSeconds--;
        updateTimerDisplay();
        if (timeRemainingSeconds <= 0) {
            clearInterval(questionCountdown);
            stopVoiceRecognition();
            presentQuestion(currentQ + 1);
        }
    }, 1000);
}

function updateTimerDisplay() {
    const mins = Math.floor(timeRemainingSeconds / 60);
    const secs = timeRemainingSeconds % 60;
    const badge = byId('questionTimer');
    if (badge) badge.textContent = `Time: ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function triggerIntegrityWarning(reason) {
    if (!isInterviewActive || isSubmitting) return;
    if (Date.now() - lastWarningTime < 8000) return;
    lastWarningTime = Date.now();

    warningCount++;
    byId('warningCounterBadge').innerText = `Warnings: ${warningCount} / ${MAX_WARNINGS}`;

    const banner = byId('warningBanner');
    banner.style.background = "rgba(231, 76, 60, 0.95)";
    banner.innerText = `⚠️ Warning ${warningCount}/${MAX_WARNINGS}: ${reason}`;
    banner.style.display = 'block';

    setTimeout(() => {
        if (banner) banner.style.display = 'none';
    }, 4000);

    if (warningCount >= MAX_WARNINGS) {
        terminateInterviewDisqualified(reason);
    }
}

function initEyeContactTracking(videoElement) {
    if (typeof FaceMesh === 'undefined' || typeof Camera === 'undefined') return;
    try {
        const faceMesh = new FaceMesh({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
        });

        faceMesh.setOptions({
            maxNumFaces: 1,
            refineLandmarks: true,
            minDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5
        });

        faceMesh.onResults(onFaceMeshResults);

        faceMeshCamera = new Camera(videoElement, {
            onFrame: async () => {
                if (isInterviewActive && !isSubmitting) await faceMesh.send({ image: videoElement });
            },
            width: 640,
            height: 480
        });
        faceMeshCamera.start();
    } catch (e) {
        console.error("FaceMesh init error:", e);
    }
}

function onFaceMeshResults(results) {
    if (!isInterviewActive || isSubmitting) return;

    if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {
        offCenterGazeFrames++;
        if (offCenterGazeFrames > 45) {
            triggerIntegrityWarning("No candidate face detected on camera!");
            offCenterGazeFrames = 0;
        }
        return;
    }

    const landmarks = results.multiFaceLandmarks[0];
    const leftIris = landmarks[468];
    const rightIris = landmarks[473];

    const leftEyeWidth = landmarks[133].x - landmarks[33].x;
    const rightEyeWidth = landmarks[263].x - landmarks[362].x;

    const leftGazeRatio = (leftIris.x - landmarks[33].x) / leftEyeWidth;
    const rightGazeRatio = (rightIris.x - landmarks[362].x) / rightEyeWidth;

    const avgGazeRatio = (leftGazeRatio + rightGazeRatio) / 2;

    if (avgGazeRatio < 0.30 || avgGazeRatio > 0.70) {
        offCenterGazeFrames++;
        if (offCenterGazeFrames > 30) {
            triggerIntegrityWarning("Please maintain eye contact with the camera!");
            offCenterGazeFrames = 0;
        }
    } else {
        offCenterGazeFrames = Math.max(0, offCenterGazeFrames - 1);
    }
}

function terminateInterviewDisqualified(reason) {
    isInterviewActive = false;
    isSubmitting = true;
    clearInterval(questionCountdown);
    stopVoiceRecognition();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (faceMeshCamera) try { faceMeshCamera.stop(); } catch (e) {}
    stopCameraStream();
    exitFullScreenSafely();

    byId('interviewScreen').style.display = 'none';
    byId('accessDeniedScreen').style.display = 'flex';
    byId('accessDeniedTitle').innerText = "Interview Terminated";
    byId('accessDeniedText').innerText = `You were disqualified: ${reason}`;
}

function finishInterview() {
    if (isSubmitting) return;
    isSubmitting = true;
    isInterviewActive = false;

    clearInterval(questionCountdown);
    stopVoiceRecognition();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (faceMeshCamera) try { faceMeshCamera.stop(); } catch (e) {}
    exitFullScreenSafely();

    const showCompletionUI = () => {
        stopCameraStream();
        sessionStorage.setItem("technical_round_candidate", JSON.stringify(candidateData));

        if (currentSessionId) {
            fetch('/api/complete-interview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    session_id: currentSessionId,
                    status: 'completed',
                    recordedVideoUrl: candidateData.recordedVideoUrl
                })
            }).catch(() => {});
        }

        const interviewEl = byId('interviewScreen');
        const modalEl = byId('completionModal');
        if (interviewEl) interviewEl.style.display = 'none';
        if (modalEl) {
            modalEl.style.display = 'flex';
            modalEl.style.zIndex = '9999';
        }
    };

    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        const saveTimeout = setTimeout(showCompletionUI, 1500);

        mediaRecorder.onstop = () => {
            clearTimeout(saveTimeout);
            try {
                const blob = new Blob(recordedChunks, { type: 'video/webm' });
                const videoReader = new FileReader();
                videoReader.readAsDataURL(blob);
                videoReader.onloadend = () => {
                    candidateData.recordedVideoUrl = videoReader.result;
                    showCompletionUI();
                };
            } catch (e) {
                showCompletionUI();
            }
        };
        try {
            mediaRecorder.stop();
        } catch (e) {
            clearTimeout(saveTimeout);
            showCompletionUI();
        }
    } else {
        showCompletionUI();
    }
}

// Submit button click handler
function stopInterviewEarly() {
    finishInterview();
}
let isSpeakingWarning = false;

function triggerIntegrityWarning(reason) {
    if (!isInterviewActive || isSubmitting || isSpeakingWarning) return;
    if (Date.now() - lastWarningTime < 8000) return;
    lastWarningTime = Date.now();

    warningCount++;
    byId('warningCounterBadge').innerText = `Warnings: ${warningCount} / ${MAX_WARNINGS}`;

    const banner = byId('warningBanner');
    banner.style.background = "rgba(231, 76, 60, 0.95)";
    banner.innerText = `⚠️ Warning ${warningCount}/${MAX_WARNINGS}: ${reason}`;
    banner.style.display = 'block';

    // Log warning to Flask backend if session exists
    if (currentSessionId) {
        fetch('/api/log-warning', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                session_id: currentSessionId,
                warning_number: warningCount,
                reason: reason
            })
        }).catch(() => {});
    }

    const candidateName = candidateData.name || "Candidate";
    isSpeakingWarning = true;

    // 3rd Warning -> AI warns candidate by name and terminates interview
    if (warningCount >= MAX_WARNINGS) {
        const finalWarningSpeech = `${candidateName}, warning ${warningCount} of ${MAX_WARNINGS}. ${reason}. Maximum warnings reached. Your interview is now terminated.`;
        speakAIQuestion(finalWarningSpeech, () => {
            isSpeakingWarning = false;
            terminateInterviewDisqualified(reason);
        });
        return;
    }

    // 1st or 2nd Warning -> AI addresses candidate by name and tells them the warning
    const warningSpeech = `${candidateName}, warning ${warningCount} of ${MAX_WARNINGS}. ${reason}. Please follow the interview rules.`;

    speakAIQuestion(warningSpeech, () => {
        isSpeakingWarning = false;

        setTimeout(() => {
            if (banner) banner.style.display = 'none';
        }, 2500);

        // Resume voice listener ("repeat" / "next") so candidate can continue answering
        if (isInterviewActive && !isSubmitting) {
            listenForQuestionCommands();
        }
    });
}