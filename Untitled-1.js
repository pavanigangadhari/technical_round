function speakAIQuestion(text, onComplete) {
    if (!('speechSynthesis' in window)) {
        if (onComplete) onComplete();
        return;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    let callbackCalled = false;
    const safeComplete = () => {
        if (!callbackCalled) {
            callbackCalled = true;
            clearTimeout(fallbackTimer);
            if (onComplete) onComplete();
        }
    };

    utterance.onend = safeComplete;
    utterance.onerror = safeComplete;

    // Dynamic fallback timeout based on text length so long questions aren't cut off
    const estimatedDurationMs = Math.max(8000, text.length * 90);
    const fallbackTimer = setTimeout(safeComplete, estimatedDurationMs);

    window.speechSynthesis.speak(utterance);
}

// Listen for candidate saying "Yes" / "Start" / "Ready" before Question 1
function waitForCandidateConfirmation(onConfirmed) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    // If browser doesn't support SpeechRecognition, start after a short pause
    if (!SpeechRecognition) {
        setTimeout(onConfirmed, 2000);
        return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    let confirmed = false;

    const proceed = () => {
        if (!confirmed) {
            confirmed = true;
            clearTimeout(autoStartTimeout);
            try { recognition.stop(); } catch (e) {}
            onConfirmed();
        }
    };

    recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript.toLowerCase();
        if (
            transcript.includes("yes") ||
            transcript.includes("yeah") ||
            transcript.includes("start") ||
            transcript.includes("ready") ||
            transcript.includes("sure") ||
            transcript.includes("ok")
        ) {
            proceed();
        }
    };

    recognition.onerror = () => {
        // Fallback if mic is busy with MediaRecorder
        setTimeout(proceed, 2000);
    };

    recognition.onend = () => {
        // Restart listening if not yet confirmed and interview is still active
        if (!confirmed && isInterviewActive) {
            try { recognition.start(); } catch (e) { proceed(); }
        }
    };

    // Safety fallback: auto-start Question 1 if no voice response is detected within 10 seconds
    const autoStartTimeout = setTimeout(proceed, 10000);

    try {
        recognition.start();
    } catch (e) {
        proceed();
    }
}

async function captureAndStart() {
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
    }

    // Reset questions array to prevent duplicates if restarted
    questions = [
        { prompt: "Tell me about yourself and walk me through your background." }
    ];
    const resumeQuestions = generateResumeBasedQuestions(candidateData.resumeText);
    resumeQuestions.forEach(qPrompt => questions.push({ prompt: qPrompt }));

    capturePhoto();
    byId('captureScreen').style.display = 'none';
    byId('interviewScreen').style.display = 'block';
    
    enterFullScreen();
    setupFullscreenListener();

    const liveVideo = byId('webcam');
    liveVideo.srcObject = mediaStream;

    isInterviewActive = true;
    startVideoRecording();
    initEyeContactTracking(liveVideo);

    // Step 1: AI greets the candidate by name and asks to start
    const greetingText = `Hi ${candidateData.name}, welcome to your AI interview. Can you start the interview?`;
    
    speakAIQuestion(greetingText, () => {
        // Step 2: Wait for candidate to say "Yes / Start / Ready", then ask questions one by one
        waitForCandidateConfirmation(() => {
            presentQuestion(0);
        });
    });
}

function presentQuestion(index) {
    if (!isInterviewActive) return;

    if (index >= questions.length) {
        finishInterview();
        return;
    }

    currentQ = index;
    const promptText = `Question ${currentQ + 1}: ${questions[currentQ].prompt}`;

    byId('warningBanner').style.display = 'none';

    // AI speaks the current question, then starts the 2-minute countdown before moving to the next
    speakAIQuestion(promptText, () => {
        startQuestionTimer();
    });
}