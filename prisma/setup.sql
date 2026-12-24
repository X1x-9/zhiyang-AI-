CREATE TABLE IF NOT EXISTS `User` (
  `id` VARCHAR(191) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `passwordHash` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NOT NULL DEFAULT '',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `User_email_key` (`email`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `HealthProfile` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NULL,
  `displayName` VARCHAR(191) NOT NULL DEFAULT '林同学',
  `goal` VARCHAR(191) NOT NULL DEFAULT '温和减脂',
  `dietaryNotes` VARCHAR(1000) NOT NULL DEFAULT '',
  `data` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `HealthProfile_userId_key` (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `MealRecord` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `eatenAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `title` VARCHAR(191) NOT NULL,
  `mealType` ENUM('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER') NOT NULL DEFAULT 'OTHER',
  `items` JSON NOT NULL,
  `estimatedKcal` INTEGER NULL,
  `lowerKcal` INTEGER NULL,
  `upperKcal` INTEGER NULL,
  `proteinG` DOUBLE NULL,
  `carbsG` DOUBLE NULL,
  `fatG` DOUBLE NULL,
  `notes` VARCHAR(1000) NOT NULL DEFAULT '',
  `status` ENUM('PENDING', 'CONFIRMED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `MealRecord_profileId_eatenAt_idx` (`profileId`, `eatenAt`),
  INDEX `MealRecord_status_createdAt_idx` (`status`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PlanVersion` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `version` INTEGER NOT NULL,
  `plan` JSON NOT NULL,
  `activeAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `PlanVersion_profileId_version_key` (`profileId`, `version`),
  INDEX `PlanVersion_profileId_activeAt_idx` (`profileId`, `activeAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PlanAdjustment` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `dayKey` VARCHAR(10) NOT NULL,
  `nextDayKey` VARCHAR(10) NOT NULL,
  `baseVersion` INTEGER NOT NULL,
  `adjustment` JSON NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `PlanAdjustment_profileId_dayKey_key` (`profileId`, `dayKey`),
  INDEX `PlanAdjustment_profileId_updatedAt_idx` (`profileId`, `updatedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `Feedback` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `topic` VARCHAR(191) NOT NULL,
  `rating` INTEGER NULL,
  `note` VARCHAR(1000) NOT NULL DEFAULT '',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `Feedback_profileId_createdAt_idx` (`profileId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WeightRecord` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `dateKey` VARCHAR(10) NOT NULL,
  `kg` DOUBLE NOT NULL,
  `note` VARCHAR(100) NOT NULL DEFAULT '',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `WeightRecord_profileId_dateKey_key` (`profileId`, `dateKey`),
  INDEX `WeightRecord_profileId_dateKey_idx` (`profileId`, `dateKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `WorkoutRecord` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `dateKey` VARCHAR(10) NOT NULL,
  `sessionKey` VARCHAR(191) NOT NULL,
  `title` VARCHAR(120) NOT NULL,
  `minutes` INTEGER NOT NULL,
  `steps` JSON NOT NULL,
  `completedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `WorkoutRecord_profileId_dateKey_sessionKey_key` (`profileId`, `dateKey`, `sessionKey`),
  INDEX `WorkoutRecord_profileId_dateKey_idx` (`profileId`, `dateKey`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `KnowledgeChunk` (
  `id` VARCHAR(191) NOT NULL,
  `docId` VARCHAR(64) NULL,
  `title` VARCHAR(191) NOT NULL,
  `section` VARCHAR(191) NULL,
  `source` VARCHAR(512) NOT NULL,
  `content` LONGTEXT NOT NULL,
  `embedding` JSON NULL,
  `reviewedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `KnowledgeChunk_source_idx` (`source`),
  INDEX `KnowledgeChunk_docId_idx` (`docId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `HealthProfile`
  ADD CONSTRAINT `HealthProfile_userId_fkey`
  FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `MealRecord`
  ADD CONSTRAINT `MealRecord_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `PlanVersion`
  ADD CONSTRAINT `PlanVersion_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `PlanAdjustment`
  ADD CONSTRAINT `PlanAdjustment_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `Feedback`
  ADD CONSTRAINT `Feedback_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `WeightRecord`
  ADD CONSTRAINT `WeightRecord_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `WorkoutRecord`
  ADD CONSTRAINT `WorkoutRecord_profileId_fkey`
  FOREIGN KEY (`profileId`) REFERENCES `HealthProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS `PriceSource` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(20) NOT NULL,
  `area` VARCHAR(40) NOT NULL,
  `authority` VARCHAR(120) NOT NULL,
  `cadence` VARCHAR(10) NOT NULL DEFAULT 'weekly',
  `enabled` BOOLEAN NOT NULL DEFAULT true,
  `lastCheckedAt` DATETIME(3) NULL,
  `lastSuccessAt` DATETIME(3) NULL,
  `lastExpiryCheckAt` DATETIME(3) NULL,
  `nextAttemptAt` DATETIME(3) NULL,
  `consecutiveFailures` INT NOT NULL DEFAULT 0,
  `lastStatus` VARCHAR(20) NULL,
  `lastError` VARCHAR(500) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `PriceSource_key_key` (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `FoodPriceHistory` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `sourceKey` VARCHAR(20) NOT NULL,
  `kind` VARCHAR(12) NOT NULL DEFAULT 'market',
  `itemId` VARCHAR(40) NOT NULL,
  `price` DOUBLE NOT NULL,
  `unit` VARCHAR(24) NOT NULL,
  `date` DATE NOT NULL,
  `period` VARCHAR(30) NULL,
  `sourceName` VARCHAR(120) NOT NULL,
  `url` VARCHAR(600) NOT NULL,
  `flagged` BOOLEAN NOT NULL DEFAULT false,
  `flagReason` VARCHAR(200) NULL,
  `crawledAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `FoodPriceHistory_sourceKey_kind_itemId_date_key` (`sourceKey`, `kind`, `itemId`, `date`),
  INDEX `FoodPriceHistory_sourceKey_date_idx` (`sourceKey`, `date`),
  INDEX `FoodPriceHistory_itemId_date_idx` (`itemId`, `date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `PriceCrawlLog` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `sourceKey` VARCHAR(20) NOT NULL,
  `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `durationMs` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(20) NOT NULL,
  `items` INT NOT NULL DEFAULT 0,
  `message` VARCHAR(500) NULL,
  PRIMARY KEY (`id`),
  INDEX `PriceCrawlLog_sourceKey_startedAt_idx` (`sourceKey`, `startedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `FoodPriceHistory`
  ADD CONSTRAINT `FoodPriceHistory_sourceKey_fkey`
  FOREIGN KEY (`sourceKey`) REFERENCES `PriceSource`(`key`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `PriceCrawlLog`
  ADD CONSTRAINT `PriceCrawlLog_sourceKey_fkey`
  FOREIGN KEY (`sourceKey`) REFERENCES `PriceSource`(`key`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS `AgentProposal` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'pending',
  `reason` VARCHAR(500) NOT NULL,
  `rationale` VARCHAR(1000) NOT NULL DEFAULT '',
  `targetGoal` VARCHAR(200) NOT NULL DEFAULT '',
  `patch` JSON NOT NULL,
  `baseline` JSON NOT NULL,
  `projected` JSON NOT NULL,
  `observationDays` INT NOT NULL DEFAULT 7,
  `basePlanVersion` INT NULL,
  `appliedVersion` INT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  `decidedAt` DATETIME(3) NULL,
  `expiresAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `AgentProposal_profileId_status_idx` (`profileId`, `status`),
  INDEX `AgentProposal_profileId_createdAt_idx` (`profileId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `AgentEvaluation` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `proposalId` VARCHAR(191) NOT NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'pending',
  `observationDays` INT NOT NULL DEFAULT 7,
  `dueAt` DATETIME(3) NOT NULL,
  `baseline` JSON NULL,
  `result` JSON NULL,
  `verdict` VARCHAR(32) NULL,
  `summary` VARCHAR(500) NULL,
  `evaluatedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `AgentEvaluation_proposalId_key` (`proposalId`),
  INDEX `AgentEvaluation_profileId_status_idx` (`profileId`, `status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `AgentEvaluation`
  ADD CONSTRAINT `AgentEvaluation_proposalId_fkey`
  FOREIGN KEY (`proposalId`) REFERENCES `AgentProposal`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS `AgentMemory` (
  `id` VARCHAR(191) NOT NULL,
  `profileId` VARCHAR(191) NOT NULL,
  `kind` VARCHAR(16) NOT NULL,
  `value` VARCHAR(120) NOT NULL,
  `label` VARCHAR(200) NOT NULL DEFAULT '',
  `layer` VARCHAR(10) NOT NULL DEFAULT 'long',
  `status` VARCHAR(12) NOT NULL DEFAULT 'active',
  `source` VARCHAR(12) NOT NULL DEFAULT 'user',
  `evidence` VARCHAR(500) NOT NULL DEFAULT '',
  `expiresAt` DATETIME(3) NULL,
  `confirmedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `AgentMemory_profileId_status_kind_idx` (`profileId`, `status`, `kind`),
  INDEX `AgentMemory_profileId_createdAt_idx` (`profileId`, `createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
