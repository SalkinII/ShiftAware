-- DropIndex
DROP INDEX "Shift_type_priority_idx";

-- AlterTable
ALTER TABLE "TeamMember" DROP COLUMN "experienceLevel";

-- AlterTable
ALTER TABLE "Shift" DROP COLUMN "isTemplate",
DROP COLUMN "priority",
DROP COLUMN "type";

-- AlterTable
ALTER TABLE "EnvironmentConfig" DROP COLUMN "autoAssignUnfilled";

-- AlterTable
ALTER TABLE "ShiftTemplate" DROP COLUMN "allowedLanes",
DROP COLUMN "priority",
DROP COLUMN "type";

-- DropEnum
DROP TYPE "ExperienceLevel";

-- DropEnum
DROP TYPE "ShiftType";

-- DropEnum
DROP TYPE "ShiftPriority";

