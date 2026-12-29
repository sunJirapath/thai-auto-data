/* User-defined scenarios in THB. Keep full precision until display. */
'use strict';
const CarCosts = {
  loan(price, downPercent, annualPercent, months, reducing) {
    const down = price * downPercent / 100;
    const principal = price - down;
    const rate = annualPercent / 1200;
    const monthly = !rate ? principal / months : reducing
      ? principal * rate / -Math.expm1(-months * Math.log1p(rate))
      : principal * (1 + rate * months) / months;
    const total = down + monthly * months;
    return { down, principal, monthly, total, interest: Math.max(0, total - price) };
  },
  ownership(price, interest, years, annualKm, perKm, annualFixed, residualPercent) {
    return price * (1 - residualPercent / 100) + interest + years * (annualKm * perKm + annualFixed);
  },
  energy(km, kwh100, electricity, kmPerLitre, fuelPrice, evPrice, icePrice) {
    const ev = km * kwh100 * electricity / 100;
    const ice = km * fuelPrice / kmPerLitre;
    const saving = ice - ev, premium = evPrice - icePrice;
    return { ev, ice, saving, years: premium <= 0 ? 0 : saving > 0 ? premium / saving : null };
  }
};
if (typeof module !== 'undefined') module.exports = CarCosts;
