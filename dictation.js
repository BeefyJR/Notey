/* Voice typing in the note editor: live preview, remembers the language (shared with quick add). */
let recognition = null, isListening = false;
let voiceLang = localStorage.getItem('notey_speak_lang') || 'sk-SK';

function cleanFillers(text) {
  return text
    .replace(/\b(um+|uh+|hm+|hmm+|er+|ah+|ehm+|you know|like,)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function voiceStatus(heard = '') {
  document.getElementById('voiceLangLabel').textContent = voiceLang === 'sk-SK' ? 'SK' : 'EN';
  document.getElementById('voiceLive').textContent = heard || 'Listening…';
}

function startVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return showToast('Voice typing not supported in this browser');
  if (isListening) return stopVoice();
  isListening = true;
  document.getElementById('voiceBanner').classList.add('open');
  document.getElementById('tbVoice').classList.add('active');
  const run = () => {
    const r = recognition = new SR();
    r.lang = voiceLang; r.interimResults = true;
    r.onresult = (e) => {
      if (recognition !== r) return;
      const res = e.results[e.results.length - 1];
      if (!res.isFinal) return voiceStatus(res[0].transcript);
      const text = cleanFillers(res[0].transcript);
      if (text) { document.execCommand('insertText', false, text + ' '); updateNoteMeta(); }
      voiceStatus();
    };
    r.onerror = (e) => { if (recognition === r && e.error !== 'no-speech') { stopVoice(); showToast(e.error === 'network' ? 'Speech needs internet' : 'Microphone stopped'); } };
    r.onend = () => { if (recognition === r && isListening) run(); };
    try { r.start(); } catch { stopVoice(); }
  };
  voiceStatus(); run();
}

function stopVoice() {
  isListening = false;
  const r = recognition; recognition = null;
  r?.stop();
  document.getElementById('voiceBanner')?.classList.remove('open');
  document.getElementById('tbVoice')?.classList.remove('active');
}

function toggleVoiceLang() {
  voiceLang = voiceLang === 'sk-SK' ? 'en-US' : 'sk-SK';
  localStorage.setItem('notey_speak_lang', voiceLang);
  if (isListening) { stopVoice(); startVoice(); }
}
