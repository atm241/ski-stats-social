/**
 * Shapes returned by the JSON API (/api/…), shared with the mobile app. No server imports here, so
 * the app can import this file directly. Units are metric like the database; format on display.
 */

import type { ActivityKind } from "./activityShared";

export interface ApiUser {
  username: string;
  displayName: string;
  color: string;
  /** site-relative profile photo URL (versioned, immutable); null/absent → monogram */
  avatarUrl?: string | null;
}

/** GET /api/safety/block: the people you blocked, latest first. */
export interface ApiBlocked {
  blocked: ApiUser[];
}

export interface ApiDaySummary {
  id: string;
  user: ApiUser;
  localDate: string;
  resortName: string | null;
  kind: string;
  verticalM: number;
  uphillM: number;
  distanceM: number;
  maxSpeedMps: number;
  runCount: number;
  liftCount: number;
  flagged: boolean;
  caption?: string | null;
  /** the 3D mountain this day can replay on, if we have one */
  mountain: string | null;
}

/** A photo on a ski day. Its URL needs the caller's token unless the day is public. */
export interface ApiPhoto {
  id: string;
  /** site-relative */
  url: string;
  width: number | null;
  height: number | null;
}

export interface ApiKudos {
  count: number;
  liked: boolean;
  /** signed in, and not your own day */
  canLike: boolean;
}

/** Optional fields are missing on servers older than the app. */
export interface ApiFeedDay extends ApiDaySummary {
  /** oldest first */
  photos?: ApiPhoto[];
  kudos?: ApiKudos;
  commentCount?: number;
}

/** GET /api/activity: what other people did that concerns you, latest first. */
export interface ApiActivity {
  items: ApiActivityItem[];
}

export interface ApiActivityItem {
  id: string;
  kind: ActivityKind;
  /** the latest person, for the picture; `who` names everyone */
  user: ApiUser;
  who: string;
  action: string;
  detail: string | null;
  /** what a tap opens: this day, or the person when there's none */
  dayId: string | null;
  /** the mountain of a powder alert or rope drop: `who` is its name, and a tap opens it */
  mountain: string | null;
  at: number;
  unread: boolean;
}

/** GET /api/mountains/favorites: slugs. `suggested` is where they've skied, while they have no favorites. */
export interface ApiFavorites {
  favorites: string[];
  suggested: string[];
}

/** GET and PATCH /api/me/notifications */
export interface ApiNotificationSettings {
  off: string[];
  /** the kinds this server knows; missing on servers older than the app */
  kinds?: string[];
  /** the server can send to iPhones */
  push: boolean;
}

export interface ApiFeed {
  me: ApiUser | null;
  /** unread activity when signed in; missing on servers older than the app */
  unread?: number;
  /** you follow people, and the server can send to iPhones: worth offering notifications */
  offerPush?: boolean;
  /** you follow nobody, so these are public days from everyone; missing on servers older than the app */
  everyone?: boolean;
  /** you have a day of your own; missing like `everyone` */
  hasDays?: boolean;
  days: ApiFeedDay[];
}

export interface ApiLeaderboard {
  season: string;
  seasons: string[];
  metric: string;
  scope: "public" | "friends";
  /** the top of the board, best first */
  rows: ApiLeaderboardRow[];
  /** everyone on this board */
  total: number;
  /** the caller's row, even when it's below the top rows */
  mine: ApiLeaderboardRow | null;
}

export interface ApiLeaderboardRow {
  rank: number;
  user: ApiUser;
  verticalM: number;
  days: number;
  resorts: number;
  bestDayM: number;
  uphillM: number;
}

export interface ApiTripSummary {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  primaryResort: string | null;
  mountain: string | null;
  dayCount: number;
  verticalM: number;
  runCount: number;
}

export interface ApiTripDetail extends ApiTripSummary {
  user: ApiUser;
  isMine: boolean;
  notes: string | null;
  shareCode: string | null;
  lifts: number;
  maxSpeedMps: number;
  distanceM: number;
  skiTimeS: number;
  days: ApiDaySummary[];
  crew: { user: ApiUser; sharedDays: number; runs: number; lifts: number }[];
  conquest: {
    slug: string;
    name: string;
    skied: number;
    total: number;
    newlyUnlocked: string[];
    liftsRidden: number;
    totalLifts: number;
  } | null;
}

export interface ApiProfile {
  user: ApiUser;
  kit?: {
    style: string;
    stance: string;
    headgear: string;
    jacket: string;
    pants: string;
    headgearColor: string;
    goggles: string;
    boardTop: string;
    boardBase: string;
  };
  isMe: boolean;
  following: boolean;
  followers: number;
  followingCount: number;
  lifetime: { verticalM: number; days: number };
  season: { key: string; verticalM: number; days: number; resorts: number };
  days: ApiDaySummary[];
  completions: { slug: string; name: string; skied: number; total: number }[];
  trips: ApiTripSummary[];
}

export interface ApiDayDetail extends ApiDaySummary {
  /** "public" | "friends" | "private" (see @shared/visibility) */
  visibility: string;
  isMine: boolean;
  /** oldest first; missing, with the next two, on servers older than the app */
  photos?: ApiPhoto[];
  /** how many photos the owner's plan allows on a day */
  maxPhotos?: number;
  kudos?: ApiKudos;
  /** Active /s/<code> share code, when the owner has created one */
  shareCode: string | null;
  /** Equipment used on this day (Digital Quiver), if assigned */
  gear?: { id: string; name: string; kind: string; brand?: string | null; productUrl?: string | null } | null;
  timezone: string;
  startedAt: number;
  endedAt: number;
  skiTimeS: number;
  liftTimeS: number;
  liftWaitS: number;
  longestRunM: number;
  peakEleM: number;
  /** runs and lifts in order, named from the trail map where we could */
  timeline: {
    kind: string;
    startT: number;
    endT: number;
    verticalM: number;
    maxSpeedMps: number;
    name: string | null;
    difficulty: string | null;
    /** named runs: likes, and the trail whose leaderboard to open */
    run?: { id: string; likes: number; liked: boolean; canLike: boolean; trail: string };
  }[];
  /** [secondsSinceStart, elevationM] for the altitude chart */
  profile: [number, number][];
  skiedWith: { user: ApiUser; dayId: string; runs: number; lifts: number }[];
  comments: ApiComment[];
  /** signed in, so can comment */
  canComment: boolean;
}

export interface ApiComment {
  id: string;
  user: ApiUser;
  body: string;
  createdAt: number;
  canDelete: boolean;
}

export interface ApiTrailBoard {
  mountain: string;
  trail: string;
  difficulty: string | null;
  totalRuns: number;
  /** Public board: skiers with the most laps down this trail (Local Legends). */
  legends: { dayId: string; user: ApiUser; localDate: string; laps: number }[];
  liked: { dayId: string; user: ApiUser; localDate: string; likes: number }[];
  /** Signed-in only: you and mutual friends' best runs on this trail (private to your crew). */
  friends: { runId: string; dayId: string; user: ApiUser; localDate: string; maxSpeedMps: number; durationS: number }[];
}

export interface ApiPeople {
  results: (ApiUser & { following: boolean; friend: boolean })[];
  suggestions: (ApiUser & { following: boolean; reason: string })[];
  /** your invite link, when signed in */
  inviteUrl: string | null;
}

/** GET, POST and DELETE /api/plans: who's skiing where in the next two weeks. */
export interface ApiSkiPlans {
  /** the server's guess at today; devices go by their own clock */
  today: string;
  /** yours and your friends' */
  plans: ApiSkiPlan[];
  mountains: ApiPlanMountain[];
  /** slugs of the mountains you ski most, to offer first */
  usual: string[];
  /** how many friends could see your plans */
  friends: number;
}

export interface ApiSkiPlan {
  /** YYYY-MM-DD */
  date: string;
  /** slug, one of `mountains` */
  mountain: string;
  user: ApiUser;
  mine: boolean;
}

export interface ApiPlanMountain {
  slug: string;
  name: string;
  /** inches from 6am that day to 6am the next, by YYYY-MM-DD; a missing day has no forecast */
  snow: Record<string, number | null>;
}

/** POST /api/uploads: one entry per file sent. */
export interface ApiUploadFile {
  fileName: string;
  saved: { id: string; localDate: string; resortName: string | null; verticalM: number; flagged: boolean }[];
  notes: string[];
  error?: string;
  /** the failure was ours, not the file's: keep it and send it again */
  retry?: boolean;
}

export interface ApiUploadResponse {
  results: ApiUploadFile[];
}
