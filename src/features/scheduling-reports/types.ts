/**
 * The bodies of workforce-scheduling's reports API, as the wire carries them (snake_case; contracts/workforce-scheduling/
 * openapi-reports.yaml, served by cmd/scheduling-reports). Every figure is an aggregate of heads for one site: there is no
 * associate and no per-person series in any of these types, and src/contract/schedulingAggregates.contract.test.tsx
 * fails the day one gains a field that names a person.
 *
 * A rate is a number in [0, 1], or null where its denominator is zero: null is "no reading", never 0.
 */
export type Rate = number | null;

/** The `{items, nextCursor}` page every list answers; `nextCursor` is absent on the last page. */
export interface PageDto<T> {
  items: T[];
  nextCursor?: string;
}

export interface CoverageRowDto {
  shift_date: string;
  path_id: string;
  required_heads: number;
  scheduled_heads: number;
  counted_heads: number;
  gap_heads: number;
  surplus_heads: number;
  coverage: Rate;
}
export type CoveragePageDto = PageDto<CoverageRowDto>;

export interface StabilityRowDto {
  week_start: string;
  late_added: number;
  late_removed: number;
  late_changes: number;
}
export type StabilityPageDto = PageDto<StabilityRowDto>;

export interface AdherenceRowDto {
  shift_date: string;
  shift_code: string;
  scheduled_heads: number;
  no_shows: number;
  late_starts: number;
  no_show_rate: Rate;
  late_rate: Rate;
  miss_rate: Rate;
}
export type AdherencePageDto = PageDto<AdherenceRowDto>;

export interface FlexFiguresDto {
  vet_offers_opened: number;
  vet_offers_filled: number;
  vet_fill_rate: Rate;
  vet_ended_heads_offered: number;
  vet_ended_heads_accepted: number;
  vet_head_fill_rate: Rate;
  vto_offers_opened: number;
  vto_heads_offered: number;
  vto_heads_accepted: number;
  vto_uptake: Rate;
}
export interface FlexRowDto extends FlexFiguresDto {
  shift_date: string;
}
export type FlexPageDto = PageDto<FlexRowDto>;

export interface CoverageTotalsDto {
  required_heads: number;
  scheduled_heads: number;
  counted_heads: number;
  gap_heads: number;
  surplus_heads: number;
  coverage: Rate;
}
export interface StabilityTotalsDto {
  late_added: number;
  late_removed: number;
  late_changes: number;
}
export interface AdherenceTotalsDto {
  scheduled_heads: number;
  no_shows: number;
  late_starts: number;
  no_show_rate: Rate;
  late_rate: Rate;
  miss_rate: Rate;
}

/** The overtime share, which the producer cannot compute from its own events: `available` is false and says why. */
export interface OvertimeDto {
  available: boolean;
  reason: string;
  missing_field: string;
}

export interface SummaryDto {
  site: string;
  from: string;
  to: string;
  as_of: string;
  coverage: CoverageTotalsDto;
  stability: StabilityTotalsDto;
  adherence: AdherenceTotalsDto;
  flex: FlexFiguresDto;
  overtime: OvertimeDto;
}

/** How far the projection trails the event stream; both null while it holds no event. */
export interface FreshnessDto {
  last_event_at: string | null;
  lag_seconds: number | null;
}
