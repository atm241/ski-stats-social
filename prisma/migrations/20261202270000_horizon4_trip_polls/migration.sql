-- Horizon 4: Off-Season Crew Trip Planner & Resort Voting (TripPoll)

CREATE TABLE "TripPoll" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "targetDates" TEXT,
    "passFilter" TEXT NOT NULL DEFAULT 'any',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripPoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TripPollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "mountainSlug" TEXT NOT NULL,
    "mountainName" TEXT NOT NULL,

    CONSTRAINT "TripPollOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TripPollVote" (
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TripPollVote_pkey" PRIMARY KEY ("optionId","userId")
);

CREATE UNIQUE INDEX "TripPoll_code_key" ON "TripPoll"("code");
CREATE INDEX "TripPoll_hostId_idx" ON "TripPoll"("hostId");
CREATE UNIQUE INDEX "TripPollOption_pollId_mountainSlug_key" ON "TripPollOption"("pollId", "mountainSlug");
CREATE INDEX "TripPollOption_pollId_idx" ON "TripPollOption"("pollId");
CREATE INDEX "TripPollVote_userId_idx" ON "TripPollVote"("userId");

ALTER TABLE "TripPoll" ADD CONSTRAINT "TripPoll_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripPollOption" ADD CONSTRAINT "TripPollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "TripPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripPollVote" ADD CONSTRAINT "TripPollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "TripPollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripPollVote" ADD CONSTRAINT "TripPollVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
