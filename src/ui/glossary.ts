/** Plain-language meaning of every number and label the app shows. */
export const GLOSSARY = {
  projection: { term: 'Projected points', text: "How many fantasy points a player should score this week under your league's rules. It blends two forecasts: Sleeper's counts for 60% and the app's own for 40%." },
  winChance: { term: 'Win chance', text: "Your odds of winning this week if both lineups stay as shown. It's an estimate. Very high and very low numbers tend to be a little overconfident." },
  startType: { term: 'Safe floor, high upside, risky', text: 'Safe floor means the player rarely has a bad game. High upside means big games are possible. Risky means an injury, too few games to judge, or two forecasts that are far apart.' },
  lowHigh: { term: 'Low game and high game', text: "What a bad week and a good week look like for this player this season. About one game in four is worse than the low, and one in five is better than the high." },
  tradeValue: { term: 'Trade value', text: "What other fantasy managers pay for a player or pick, based on real trades. Only the comparison matters: a 6,000 player costs about as much as two or three 3,000 players, not exactly two, because one star is worth more than two good players." },
  positionRank: { term: 'Rank, such as WR12', text: 'The player has the 12th highest trade value among wide receivers. Lower is better.' },
  appView: { term: "The app's view", text: "The app works out its own value from production, age and your league's rules, then compares it with the trade value. \"Worth more\" means the price looks cheap. \"Worth less\" means someone may overpay you. \"About right\" means they're within 15%." },
  extraPoints: { term: 'Extra points', text: "How many more points a player should score than a backup you could easily get at the same position. It shows real value better than total points, because a backup scores something too. This season's number gives fantasy playoff weeks extra weight." },
  tags: { term: 'Sell high, hold, shop', text: "Sell high: others pay more than the app thinks the player is worth. Hold: keep unless you get a great offer. Shop: you can spare this player, so ask around." },
  direction: { term: 'Rising, steady, falling', text: 'Where the trade value is likely heading, from the past 30 days, or from age when a player is near the usual decline for the position.' },
  lineupChange: { term: 'Lineup change', text: "How many points a week a trade adds to or takes from a team's best starting lineup when everyone is healthy. +2.0 or more is a real improvement." },
  sayYes: { term: 'They say yes', text: "The app's guess at whether the other manager accepts, from the fairness of the price and how much it helps them. It isn't based on their actual replies." },
  offerLevels: { term: 'Conservative, fair, aggressive', text: 'Three prices for the same player. Conservative is a good opening offer, fair is close to even, and aggressive is the most you should pay.' },
  verdict: { term: 'Accept, negotiate, reject', text: 'Accept: it helps your team. Negotiate: not as offered, but one small change would fix it, and the app shows that change. Reject: it hurts you or barely helps.' },
  confidence: { term: 'Confidence', text: 'How sure the app is. High means its sources agree and the edge is clear. Low means they disagree, someone is hurt, or data is missing.' },
  claims: { term: 'Fact, projection, opinion', text: "Fact comes straight from a source. Projection is a forecast. Opinion is the app's judgment and could be wrong." },
  strength: { term: 'Strong, average, weak', text: "How a team's best players at a position compare with the rest of your league: top third, middle third or bottom third." },
  outlook: { term: 'Contending, rebuilding', text: "The app's guess at whether a team is trying to win now or building for later, from its lineup and record." },
  adds: { term: 'Adds', text: 'How many Sleeper teams picked up this player in the past 24 hours, across all leagues.' },
} as const
export type TermId = keyof typeof GLOSSARY

export const GUIDE: { title: string; terms: TermId[] }[] = [
  { title: 'Weekly lineup', terms: ['projection', 'winChance', 'startType', 'lowHigh'] },
  { title: 'What players are worth', terms: ['tradeValue', 'positionRank', 'appView', 'extraPoints', 'tags', 'direction'] },
  { title: 'Trades', terms: ['lineupChange', 'offerLevels', 'sayYes', 'verdict', 'strength', 'outlook'] },
  { title: 'Advice', terms: ['confidence', 'claims', 'adds'] },
]
