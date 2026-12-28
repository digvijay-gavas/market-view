// Yahoo Finance's name for an exchange symbol. Yahoo knows most BSE stocks by their numeric code, but
// not every one: National Stock Exchange of India (BSE only, code 544937) is listed there as NSE.BO.
// The saved symbol stays the code, which Groww needs (VB-021).
const BSE_NAMES={'544937':'NSE'};
export function yahooTicker({symbol,exchange}){
 return exchange==='BSE'?(BSE_NAMES[symbol]||symbol)+'.BO':symbol+'.NS';
}
