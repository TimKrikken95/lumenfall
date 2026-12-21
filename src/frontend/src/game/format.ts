export function formatCredits(cents: number): string {
  return (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatMultiplier(hundredths: number): string {
  return `${(hundredths / 100).toFixed(2)}x`
}

/** Probabilities are shown honestly, rounded to one decimal place. */
export function formatProbability(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`
}
