'use strict';
import { api } from './api-client.js';
const form = document.querySelector('#support-form');
const status = document.querySelector('#support-status');
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button'); button.disabled = true; status.textContent = '';
  try {
    const data = await api('/support', 'POST', Object.fromEntries(new FormData(form)));
    status.textContent = 'Demande enregistrée. Référence ' + data.id + '.';
    form.reset();
  } catch (error) { status.textContent = error.message || 'Envoi impossible.'; }
  finally { button.disabled = false; }
});

