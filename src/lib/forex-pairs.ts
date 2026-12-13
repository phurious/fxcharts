// Forex pairs served by the Oanda polling adapter. Shared by the symbol
// search (server) and the client-side instrument fallback so chart titles
// match regardless of when market metadata was registered.
export const OANDA_PAIRS: Record<string, string> = {
  'EUR/USD': 'Euro / U.S. Dollar',
  'GBP/USD': 'British Pound / U.S. Dollar',
  'USD/JPY': 'U.S. Dollar / Japanese Yen',
  'USD/CHF': 'U.S. Dollar / Swiss Franc',
  'AUD/USD': 'Australian Dollar / U.S. Dollar',
  'USD/CAD': 'U.S. Dollar / Canadian Dollar',
  'NZD/USD': 'New Zealand Dollar / U.S. Dollar',
  'EUR/GBP': 'Euro / British Pound',
  'EUR/JPY': 'Euro / Japanese Yen',
  'GBP/JPY': 'British Pound / Japanese Yen',
  'XAU/USD': 'Gold / U.S. Dollar',
  'XAG/USD': 'Silver / U.S. Dollar',
};
