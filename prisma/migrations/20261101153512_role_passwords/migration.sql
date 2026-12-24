-- AlterTable
ALTER TABLE "Festival" ADD COLUMN     "adminPasswordHash" TEXT,
ADD COLUMN     "adminPwVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Environment" ADD COLUMN     "adminPasswordHash" TEXT,
ADD COLUMN     "adminPwVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "memberPasswordHash" TEXT,
ADD COLUMN     "memberPwVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "EnvironmentRegistration" DROP COLUMN "role";

-- DropEnum
DROP TYPE "EnvironmentRole";

