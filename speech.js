/* VoiceBridge: Web Speech API demo with one reusable recognition instance. */
(() => {
  "use strict";

  // Protect against duplicate script imports and duplicate button/event bindings.
  if (window.__voiceBridgeSpeechInitialized) {
    console.warn("[VoiceBridge Speech] Initialization skipped: already initialized.");
    return;
  }
  window.__voiceBridgeSpeechInitialized = true;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const startButton = document.getElementById("startSpeech");
  const stopButton = document.getElementById("stopSpeech");
  const clearButton = document.getElementById("clearSpeech");
  const languageSelect = document.getElementById("speechLanguage");
  const statusText = document.getElementById("speechStatus");
  const statusDot = document.getElementById("statusDot");
  const finalTranscript = document.getElementById("finalTranscript");
  const interimTranscript = document.getElementById("interimTranscript");
  const placeholder = document.getElementById("transcriptPlaceholder");
  const fallbackAlert = document.getElementById("speechFallback");
  const serviceUnavailable = document.getElementById("speechServiceUnavailable");
  const securityWarning = document.getElementById("speechSecurityWarning");
  const fallbackInputWrap = document.getElementById("fallbackInputWrap");
  const fallbackInput = document.getElementById("fallbackInput");

  const requiredElements = [
    startButton,
    stopButton,
    clearButton,
    languageSelect,
    statusText,
    statusDot,
    finalTranscript,
    interimTranscript,
    placeholder,
    fallbackAlert,
    securityWarning,
    fallbackInputWrap,
    fallbackInput
    ,
    serviceUnavailable
  ];

  if (requiredElements.some((element) => !element)) {
    console.error("[VoiceBridge Speech] Initialization failed: required demo elements are missing.");
    return;
  }

  const isLocalhost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
  // Trust the browser's secure-context decision. Chromium may consider
  // localhost and some local file contexts trustworthy even without HTTPS.
  const isSecureOrigin = window.isSecureContext || isLocalhost;

  let recognition = null;
  let finalText = "";
  let isListening = false;
  let isStarting = false;
  let stopRequested = false;
  let permissionGranted = false;
  let permissionDenied = false;
  let permissionRequestMade = false;
  let lastRecognitionError = "";
  let clearRequested = false;

  const log = (event, details = "") => {
    if (details === "") {
      console.log(`[VoiceBridge Speech] ${event}`);
    } else {
      console.log(`[VoiceBridge Speech] ${event}`, details);
    }
  };

  const updateStatus = (message, state = "idle") => {
    statusText.textContent = message;
    statusDot.classList.toggle("listening", state === "listening");
    statusDot.classList.toggle("error", state === "error");
    log(`Status: ${message}`);
  };

  const setControls = ({ listening = false, starting = false } = {}) => {
    isListening = listening;
    isStarting = starting;
    // Keep Start clickable on insecure origins so it can explain the problem.
    // Only unsupported browsers or an active/start-in-progress session disable it.
    startButton.disabled = listening || starting || !SpeechRecognition;
    stopButton.disabled = !listening || !SpeechRecognition;
    languageSelect.disabled = listening || starting;
  };

  const updatePlaceholder = () => {
    placeholder.hidden = Boolean(finalText.trim() || interimTranscript.textContent.trim());
  };

  const enableTypedFallback = (message = "Browser not supported.") => {
    fallbackAlert.hidden = false;
    fallbackInputWrap.hidden = false;
    setControls();
    updateStatus(message, "error");
    log("Typed fallback enabled");
  };

  const showSecurityWarning = () => {
    securityWarning.hidden = false;
    setControls();
    updateStatus("Secure HTTPS or localhost connection required.", "error");
    console.error(
      "[VoiceBridge Speech] Insecure origin:",
      window.location.href,
      "Use HTTPS or localhost for microphone access."
    );
  };

  const stopPermissionStream = (stream) => {
    stream.getTracks().forEach((track) => track.stop());
    log("Permission-check microphone stream closed");
  };

  /**
   * Requests microphone access at most once during this page session.
   * The short-lived stream is only a permission preflight; recognition itself
   * continues through the browser's Web Speech service.
   */
  const ensureMicrophonePermission = async () => {
    if (permissionGranted) {
      log("Microphone permission already granted; skipping permission request");
      return true;
    }

    if (permissionDenied) {
      updateStatus("Microphone permission denied.", "error");
      log("Permission request skipped because access was previously denied");
      return false;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      updateStatus("Browser not supported.", "error");
      console.error("[VoiceBridge Speech] navigator.mediaDevices.getUserMedia is unavailable.");
      return false;
    }

    // Reuse an existing browser permission without producing another prompt.
    if (navigator.permissions?.query) {
      try {
        const permission = await navigator.permissions.query({ name: "microphone" });
        log("Microphone permission state", permission.state);

        if (permission.state === "granted") {
          permissionGranted = true;
          updateStatus("Microphone access granted.");
          return true;
        }

        if (permission.state === "denied") {
          permissionDenied = true;
          permissionRequestMade = true;
          updateStatus("Microphone permission denied.", "error");
          return false;
        }
      } catch (error) {
        // Some Chromium versions do not expose the microphone permission query.
        console.warn("[VoiceBridge Speech] Permissions API query unavailable:", error);
      }
    }

    if (permissionRequestMade) {
      updateStatus("Microphone access was not granted. Check browser site settings.", "error");
      log("Duplicate microphone permission prompt prevented");
      return false;
    }

    permissionRequestMade = true;
    updateStatus("Requesting microphone access...");
    log("Requesting microphone permission");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionGranted = true;
      stopPermissionStream(stream);
      updateStatus("Microphone access granted.");
      log("Microphone permission granted");
      return true;
    } catch (error) {
      const denied = error.name === "NotAllowedError" || error.name === "SecurityError";
      permissionDenied = denied;
      updateStatus(
        denied ? "Microphone permission denied." : "Microphone access failed.",
        "error"
      );
      console.error("[VoiceBridge Speech] Microphone permission error:", error);
      return false;
    }
  };

  const startRecognition = async () => {
    if (!recognition || isListening || isStarting) {
      log("Start ignored", { isListening, isStarting, hasRecognition: Boolean(recognition) });
      return;
    }

    if (!isSecureOrigin) {
      showSecurityWarning();
      return;
    }

    setControls({ starting: true });
    stopRequested = false;
    clearRequested = false;
    lastRecognitionError = "";

    const hasPermission = await ensureMicrophonePermission();
    if (!hasPermission) {
      setControls();
      return;
    }

    if (clearRequested) {
      setControls();
      log("Pending recognition start cancelled by Clear");
      return;
    }

    recognition.lang = languageSelect.value;
    log("Starting recognition", { language: recognition.lang });

    try {
      // The same recognition object is reused for every listening session.
      recognition.start();
    } catch (error) {
      setControls();
      updateStatus(
        error.name === "InvalidStateError"
          ? "Speech recognition is already starting."
          : "Unable to start speech recognition.",
        "error"
      );
      console.error("[VoiceBridge Speech] recognition.start() failed:", error);
    }
  };

  const stopRecognition = () => {
    if (!recognition || !isListening) {
      log("Stop ignored: recognition is not active");
      return;
    }

    stopRequested = true;
    stopButton.disabled = true;
    updateStatus("Stopping...");
    log("Stopping recognition");

    try {
      recognition.stop();
    } catch (error) {
      console.error("[VoiceBridge Speech] recognition.stop() failed:", error);
      updateStatus("Unable to stop speech recognition.", "error");
      setControls();
    }
  };

  if (!SpeechRecognition) {
    console.error("[VoiceBridge Speech] Web Speech API is not supported in this browser.");
    enableTypedFallback("Browser not supported.");
  } else {
    if (!isSecureOrigin) {
      showSecurityWarning();
    }

    // Exactly one SpeechRecognition instance is created for the page.
    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = languageSelect.value;
    log("Single SpeechRecognition instance created");

    recognition.onstart = () => {
      setControls({ listening: true });
      updateStatus("Listening...", "listening");
      log("onstart");
    };

    recognition.onaudiostart = () => {
      updateStatus("Listening...", "listening");
      if (serviceUnavailable) serviceUnavailable.hidden = true;
      log("onaudiostart: microphone audio capture started");
    };

    recognition.onspeechstart = () => {
      updateStatus("Listening... speech detected.", "listening");
      log("onspeechstart");
    };

    recognition.onspeechend = () => {
      updateStatus("Processing speech...", "listening");
      log("onspeechend");
    };

    recognition.onresult = (event) => {
      let interimText = "";
      let receivedFinalResult = false;

      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const transcript = event.results[index][0].transcript;
        if (event.results[index].isFinal) {
          finalText += `${transcript.trim()} `;
          receivedFinalResult = true;
        } else {
          interimText += transcript;
        }
      }

      finalTranscript.textContent = finalText;
      interimTranscript.textContent = interimText;
      updatePlaceholder();
      updateStatus(receivedFinalResult ? "Speech recognized." : "Listening...", "listening");
      log("onresult", {
        final: receivedFinalResult,
        interimText,
        transcriptLength: finalText.length
      });
    };

    recognition.onerror = (event) => {
      const messages = {
        "not-allowed": "Microphone permission denied.",
        "service-not-allowed": "Speech recognition service permission denied.",
        "audio-capture": "No microphone was detected.",
        "network": "Speech recognition service is unavailable.",
        "no-speech": "No speech detected.",
        "aborted": stopRequested ? "Listening stopped." : "Speech recognition was interrupted.",
        "language-not-supported": "The selected language is not supported."
      };

      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        permissionDenied = true;
        permissionGranted = false;
        permissionRequestMade = true;
      }

      lastRecognitionError = messages[event.error] || "Speech recognition error.";
      // Show a dedicated notice when the browser reports a network/service error.
      if (event.error === "network") {
        if (serviceUnavailable) serviceUnavailable.hidden = false;
        // Prevent further attempts until the issue is addressed.
        startButton.disabled = true;
      } else if (serviceUnavailable) {
        serviceUnavailable.hidden = true;
      }
      updateStatus(lastRecognitionError, "error");
      setControls();
      console.error("[VoiceBridge Speech] onerror:", event.error, event.message || "");
    };

    recognition.onend = () => {
      const endedAfterError = Boolean(lastRecognitionError);
      const completedMessage = finalText.trim() ? "Speech recognized." : "Ready to listen";

      interimTranscript.textContent = "";
      updatePlaceholder();
      setControls();

      if (clearRequested) {
        updateStatus("");
      } else if (!endedAfterError) {
        updateStatus(stopRequested ? "Listening stopped." : completedMessage);
      }

      log("onend", {
        stopRequested,
        endedAfterError,
        hasTranscript: Boolean(finalText.trim())
      });
      stopRequested = false;
      clearRequested = false;
    };

    startButton.addEventListener("click", startRecognition);
    stopButton.addEventListener("click", stopRecognition);
  }

  clearButton.addEventListener("click", () => {
    clearRequested = true;

    if (recognition && isListening) {
      stopRequested = true;
      recognition.stop();
    }

    finalText = "";
    lastRecognitionError = "";
    finalTranscript.textContent = "";
    interimTranscript.textContent = "";
    fallbackInput.value = "";
    if (serviceUnavailable) serviceUnavailable.hidden = true;
    updatePlaceholder();
    updateStatus("");
    log("Transcript and status cleared");
    startButton.focus();
  });

  fallbackInput.addEventListener("input", () => {
    finalText = fallbackInput.value;
    finalTranscript.textContent = finalText;
    updatePlaceholder();
    updateStatus(finalText ? "Previewing typed transcript." : "Browser not supported.");
  });

  languageSelect.addEventListener("change", () => {
    if (recognition) recognition.lang = languageSelect.value;
    updateStatus("Language updated.");
    log("Recognition language changed", languageSelect.value);
  });

  setControls();
})();
