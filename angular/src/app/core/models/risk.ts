export type RiskLevel = 'low' | 'medium' | 'high';

export type RiskDecision = 'pending' | 'approved' | 'blocked';

export interface RiskAlert {
  readonly id: string;
  readonly transactionId: string;
  readonly description: string;
  readonly amountBrl: number;
  readonly score: number;
  readonly level: RiskLevel;
  readonly reasons: readonly string[];
  readonly createdAtIso: string;
  readonly decision: RiskDecision;
}

/** Converte a pontuação (0 a 100) em nível. */
export function riskLevelFromScore(score: number): RiskLevel {
  if (score >= 70) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}
