/* User-defined scenarios in THB. Keep full precision until display. */
'use strict';
const CarCosts = {
  defaults: Object.freeze({
    down: 20, rate: 3, term: 60, method: 'flat',
    km: 15000, fixed: 20000, resale5: 50,
    kwh: 16, tariff: 5, eff: 14, fuel: 36, energy: 2.5
  }),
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
  },
  compare(price, powertrain, assumptions) {
    const { down, rate, term, method, km, fixed, resale5, kwh, tariff, eff, fuel, energy } = assumptions;
    const loan = CarCosts.loan(price, down, rate, term, method === 'reducing');
    const unitCost = CarCosts.energy(1, kwh, tariff, eff, fuel, 0, 0);
    const perKm = powertrain === 'bev' ? unitCost.ev : powertrain === 'fuel' ? unitCost.ice : energy;
    return {
      monthly: loan.monthly,
      annualEnergy: km * perKm,
      total: CarCosts.ownership(price, loan.interest, 5, km, perKm, fixed, resale5)
    };
  }
};
if (typeof module !== 'undefined') module.exports = CarCosts;
