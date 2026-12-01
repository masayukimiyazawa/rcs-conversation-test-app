const MAX_MESSAGES = 300;
const MAX_EVENTS = 100;

const messages = [];
const events = [];
let sequence = 0;

let customerNumber = '';

export function addMessage(message) {
  const item = {
    id: `m_${++sequence}`,
    createdAt: new Date().toISOString(),
    status: 'local',
    ...message,
  };
  messages.push(item);
  if (messages.length > MAX_MESSAGES) messages.splice(0, messages.length - MAX_MESSAGES);
  return item;
}

export function addRawEvent(kind, payload) {
  events.push({
    id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    kind,
    payload,
  });
  if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
}

export function updateStatus(messageUuid, payload) {
  if (!messageUuid) return null;
  const target = messages.find((message) => message.messageUuid === messageUuid);
  if (!target) return null;
  target.status = payload.status || target.status;
  target.statusUpdatedAt = payload.timestamp || new Date().toISOString();
  return target;
}

export function listMessages() {
  return messages.slice();
}

export function listEvents() {
  return events.slice().reverse();
}

export function getCustomerNumber() {
  return customerNumber;
}

export function setCustomerNumber(value) {
  customerNumber = String(value || '').replace(/^(?:\+|00)/, '').trim();
  return customerNumber;
}
