function clean(value, fallback = 'Not provided') {
  if (value === null || value === undefined || value === '') return fallback;
  if (Array.isArray(value)) return value.length ? value.join(', ') : fallback;
  if (typeof value === 'object') return Object.keys(value).length ? JSON.stringify(value, null, 2).slice(0, 900) : fallback;
  return String(value).slice(0, 900);
}

function cleanEmail(value) {
  const email = clean(value);
  return email.includes('@import.local') ? 'Not provided' : email;
}

function leadEmbed(action, lead, actor, extra = {}) {
  const status = clean(lead.status || extra.status);
  const fields = [
    { name: 'Lead name', value: clean(lead.name), inline: true },
    { name: 'Phone', value: clean(lead.phone), inline: true },
    { name: 'Email', value: cleanEmail(lead.email), inline: true },
    { name: 'Company', value: clean(lead.company || lead.name), inline: true },
    { name: 'Website', value: clean(lead.website), inline: true },
    { name: 'Industry', value: clean(lead.industry || lead.serviceRequested), inline: true },
    { name: 'Competition data', value: clean(extra.competition || `${clean(lead.rating, '0')} rating / ${clean(lead.reviews, '0')} reviews`), inline: false },
    { name: 'Source', value: clean(lead.source), inline: true },
    { name: 'Appointment', value: clean(extra.appointmentAt || lead.appointmentAt), inline: true },
    { name: 'Agent assigned', value: clean(actor?.username || lead.assignedTo?.username || lead.assignedTo), inline: true },
    { name: 'Lead status', value: status, inline: true },
    { name: 'Tags', value: clean(lead.tags), inline: true },
    { name: 'Notes', value: clean(extra.notes || lead.notes || lead.message), inline: false },
    { name: 'Custom fields', value: clean(lead.customFields), inline: false },
    { name: 'Enrichment data', value: clean(lead.enrichment || extra.enrichment), inline: false },
  ];

  return {
    title: `G.A.I.A. ${action}`,
    color: action.toLowerCase().includes('appointment') ? 0x4db8ff : 0x3ecf6a,
    timestamp: new Date().toISOString(),
    fields,
  };
}

async function postWebhook(webhookUrl, embeds) {
  if (!webhookUrl) return { sent: false, reason: 'Discord webhook is not configured on the server.' };

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Green G.A.I.A.',
        embeds,
      }),
    });

    if (!response.ok) {
      console.error('Discord webhook failed:', response.status, response.statusText);
      return { sent: false, reason: `Discord returned ${response.status}` };
    }

    return { sent: true };
  } catch (error) {
    console.error('Discord webhook error:', error.message);
    return { sent: false, reason: error.message };
  }
}

async function sendDiscordNotification(action, lead, actor, extra = {}) {
  const embed = leadEmbed(action, lead, actor, extra);
  // The notes endpoint uses this dedicated secret. No webhook is ever read
  // from the client, database settings, or API request body.
  return postWebhook(process.env.GAIA_DISCORD_NOTES_WEBHOOK, [embed]);
}

function duration(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(safe / 3600)}h ${Math.floor((safe % 3600) / 60)}m`;
}

async function sendShiftNotification(action, agent, shift) {
  const fields = [
    { name: 'Agent', value: clean(agent?.username), inline: true },
    { name: 'Shift status', value: clean(shift.status), inline: true },
    { name: 'Clock-in', value: clean(new Date(shift.startedAt).toISOString()), inline: true },
    { name: 'Elapsed shift', value: duration(shift.elapsedSeconds), inline: true },
    { name: 'Net working time', value: duration(shift.netWorkingSeconds), inline: true },
    { name: 'Break used / remaining', value: `${duration(shift.breakUsedSeconds)} / ${duration(shift.breakRemainingSeconds)}`, inline: true },
    { name: 'CSV / queue time', value: duration(shift.csvSeconds), inline: true },
    { name: 'Leads assigned / completed / remaining', value: `${shift.leadsAssigned || 0} / ${shift.leadsCompleted || 0} / ${shift.leadsRemaining || 0}`, inline: false },
    { name: 'Calls attempted / connected / unanswered', value: `${shift.callsAttempted || 0} / ${shift.callsConnected || 0} / ${shift.unansweredCalls || 0}`, inline: false },
    { name: 'Yes / No / callbacks', value: `${shift.yes || 0} / ${shift.no || 0} / ${shift.callbacks || 0}`, inline: true },
    { name: 'Conversion / contact rate', value: `${shift.conversionRate || 0}% / ${shift.contactRate || 0}%`, inline: true },
  ];
  if (shift.breaks?.length) {
    fields.push({ name: 'Break activity', value: shift.breaks.map((item, index) => `#${index + 1}: ${new Date(item.startedAt).toISOString()} — ${item.endedAt ? duration(item.durationSeconds) : 'active'}`).join('\n').slice(0, 1024), inline: false });
  }
  if (shift.queueSessions?.length) {
    fields.push({ name: 'CSV / queue sessions', value: shift.queueSessions.map((item, index) => `#${index + 1}: ${new Date(item.startedAt).toISOString()} — ${item.endedAt ? duration(item.durationSeconds) : 'active'} (${item.leadCount || 0} leads)`).join('\n').slice(0, 1024), inline: false });
  }
  if (shift.endedAt) fields.push({ name: 'Clock-out', value: new Date(shift.endedAt).toISOString(), inline: true });
  return postWebhook(process.env.GAIA_DISCORD_SHIFT_WEBHOOK, [{
    title: `G.A.I.A. ${action}`,
    color: action.includes('End') ? 0x4db8ff : 0x3ecf6a,
    timestamp: new Date().toISOString(),
    fields,
  }]);
}

module.exports = { sendDiscordNotification, sendShiftNotification, leadEmbed };
