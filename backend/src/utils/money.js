// Prices are accepted as major units (2500.50) and stored as integer minor units (250050).
export const toMinor = (major) => Math.round(Number(major) * 100);

export const feeFor = (grossMinor, feeBps) => Math.round((grossMinor * feeBps) / 10000);

// fiat minor units (kobo/cents) -> crypto micro-units (6 decimals: 1 RLUSD = 1,000,000), rounded UP so the platform is never short.
export function fiatMinorToMicro(minor, fiatPerUnit) {
  const micro = (minor / 100 / fiatPerUnit) * 1_000_000;
  return Math.ceil(Number(micro.toFixed(3)));
}

// 1234567 micro-units -> "1.234567"; 12500000 -> "12.5"; 3000000 -> "3"  (exact, no floats)
export function microToDecimalString(micro) {
  const n = BigInt(micro);
  const whole = n / 1_000_000n;
  const frac = (n % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}
