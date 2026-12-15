'use strict';
const form = document.querySelector('#support-form');
const status = document.querySelector('#support-status');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button'); button.disabled = true; status.textContent = '';
  try {
    const response = await fetch('/api/support', { method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify(Object.fromEntries(new FormData(form))) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    status.textContent = 'Demande enregistrée. Référence ' + data.id + '.';
    form.reset();
  } catch (error) { status.textContent = error.message || 'Envoi impossible.'; }
  finally { button.disabled = false; }
});
