/* VoiceBridge: shared interface interactions */
(() => {
  "use strict";

  const root = document.documentElement;
  const navbar = document.getElementById("mainNav");
  const navbarMenu = document.getElementById("navbarMenu");
  const themeToggle = document.getElementById("themeToggle");
  const backToTop = document.getElementById("backToTop");
  const year = document.getElementById("currentYear");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const setTheme = (theme) => {
    root.setAttribute("data-bs-theme", theme);
    themeToggle.setAttribute("aria-pressed", String(theme === "light"));
    themeToggle.setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
    localStorage.setItem("voicebridge-theme", theme);
  };

  const savedTheme = localStorage.getItem("voicebridge-theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    setTheme(savedTheme);
  } else {
    setTheme("dark");
  }

  themeToggle.addEventListener("click", () => {
    setTheme(root.getAttribute("data-bs-theme") === "dark" ? "light" : "dark");
  });

  const handleScroll = () => {
    const hasScrolled = window.scrollY > 24;
    navbar.classList.toggle("scrolled", hasScrolled);
    backToTop.classList.toggle("visible", window.scrollY > 650);
  };

  window.addEventListener("scroll", handleScroll, { passive: true });
  handleScroll();

  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      const targetId = link.getAttribute("href");
      if (!targetId || targetId === "#") return;

      const target = document.querySelector(targetId);
      if (!target) return;

      event.preventDefault();
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });

      if (navbarMenu.classList.contains("show") && window.bootstrap) {
        bootstrap.Collapse.getOrCreateInstance(navbarMenu).hide();
      }
    });
  });

  backToTop.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  });

  // Progressive reveals use one observer to minimize main-thread work.
  const revealElements = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reducedMotion) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px" });

    revealElements.forEach((element) => revealObserver.observe(element));
  } else {
    revealElements.forEach((element) => element.classList.add("is-visible"));
  }

  // Count up only when the statistics panel enters the viewport.
  const counters = document.querySelectorAll(".counter");
  const animateCounter = (counter) => {
    const target = Number(counter.dataset.target);
    const duration = 1300;
    const startTime = performance.now();

    const update = (now) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      counter.textContent = Math.round(target * eased).toLocaleString();
      if (progress < 1) requestAnimationFrame(update);
    };

    requestAnimationFrame(update);
  };

  if ("IntersectionObserver" in window) {
    const counterObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          counters.forEach(animateCounter);
          observer.disconnect();
        }
      });
    }, { threshold: 0.35 });

    if (counters[0]) counterObserver.observe(counters[0].closest(".stats-panel"));
  } else {
    counters.forEach((counter) => {
      counter.textContent = Number(counter.dataset.target).toLocaleString();
    });
  }

  // Accessible typing effect. The live region contains one complete phrase at a time.
  const typingElement = document.getElementById("typingText");
  const phrases = [
    "deaf learners",
    "hard-of-hearing learners",
    "dyslexic thinkers",
    "hands-free creators",
    "every way of learning"
  ];

  if (typingElement && !reducedMotion) {
    let phraseIndex = 0;
    let characterIndex = phrases[0].length;
    let deleting = true;

    const type = () => {
      const phrase = phrases[phraseIndex];

      if (deleting) {
        characterIndex -= 1;
        typingElement.textContent = phrase.slice(0, characterIndex);
        if (characterIndex === 0) {
          deleting = false;
          phraseIndex = (phraseIndex + 1) % phrases.length;
        }
      } else {
        characterIndex += 1;
        typingElement.textContent = phrases[phraseIndex].slice(0, characterIndex);
        if (characterIndex === phrases[phraseIndex].length) {
          deleting = true;
          window.setTimeout(type, 1450);
          return;
        }
      }

      window.setTimeout(type, deleting ? 42 : 72);
    };

    window.setTimeout(type, 1400);
  }

  // Contact form is client-side only and clearly communicates that state.
  const contactForm = document.getElementById("contactForm");
  const message = document.getElementById("message");
  const messageCount = document.getElementById("messageCount");
  const formSuccess = document.getElementById("formSuccess");

  message.addEventListener("input", () => {
    messageCount.textContent = `${message.value.length} / 1000`;
  });

  contactForm.addEventListener("submit", (event) => {
    event.preventDefault();
    event.stopPropagation();

    if (!contactForm.checkValidity()) {
      contactForm.classList.add("was-validated");
      const firstInvalid = contactForm.querySelector(":invalid");
      firstInvalid?.focus();
      formSuccess.hidden = true;
      return;
    }

    contactForm.classList.remove("was-validated");
    formSuccess.hidden = false;
    formSuccess.focus?.();
    contactForm.reset();
    messageCount.textContent = "0 / 1000";
    window.setTimeout(() => {
      formSuccess.hidden = true;
    }, 7000);
  });

  // Keep Bootstrap accordion aria state synchronized even with keyboard activation.
  document.querySelectorAll(".faq-accordion .accordion-button").forEach((button) => {
    button.addEventListener("keydown", (event) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...document.querySelectorAll(".faq-accordion .accordion-button")];
      const current = buttons.indexOf(button);
      let next = current;

      if (event.key === "ArrowDown") next = (current + 1) % buttons.length;
      if (event.key === "ArrowUp") next = (current - 1 + buttons.length) % buttons.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = buttons.length - 1;
      buttons[next].focus();
    });
  });

  year.textContent = new Date().getFullYear();
})();
