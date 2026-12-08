export const RAFFLE_STATUS = {
  coming_soon: { label: 'Coming Soon', cls: 'bg-sky text-ocean', text: 'The Grand Raffle Draw will take place during the celebration in Cox’s Bazar.' },
  ready: { label: 'Ready', cls: 'bg-gold text-navy', text: 'Everything is set. The draw will begin shortly at the event.' },
  live: { label: 'Live Now', cls: 'bg-red-600 text-white', text: 'The Grand Raffle Draw is happening right now on stage!' },
  paused: { label: 'Paused', cls: 'bg-amber-100 text-amber-900', text: 'The draw is paused for a moment. It will resume shortly.' },
  completed: { label: 'Draw Completed', cls: 'bg-emerald-600 text-white', text: 'All gifts have been drawn. Congratulations to all the lucky stars!' },
};
export const raffleStatusInfo = (s) => RAFFLE_STATUS[s] || RAFFLE_STATUS.coming_soon;
