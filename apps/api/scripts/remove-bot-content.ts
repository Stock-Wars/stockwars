/**
 * Soft-deletes stocks created by bots and comments authored by bots so
 * they disappear from every user-facing surface (discovery, leaderboards,
 * search, top holders, comment threads). Uses the documented
 * `Stock.forceDeletedAt` + `Comment.deletedAt` columns — FK-preserving,
 * reversible by nulling the columns out.
 *
 * Run as:
 *   pnpm --filter @stockwars/api tsx scripts/remove-bot-content.ts          # dry run
 *   pnpm --filter @stockwars/api tsx scripts/remove-bot-content.ts --apply  # execute
 */
import { prisma } from '../src/lib/prisma.js';

async function main() {
  const apply = process.argv.includes('--apply');

  const bots = await prisma.user.findMany({
    where: { isBot: true },
    select: { id: true, username: true },
  });

  console.log(`Found ${bots.length} bot users.`);
  if (bots.length === 0) {
    console.log('Nothing to do.');
    return;
  }

  const botIds = bots.map((b) => b.id);

  const stockCount = await prisma.stock.count({
    where: { creatorId: { in: botIds }, forceDeletedAt: null },
  });
  const commentCount = await prisma.comment.count({
    where: { userId: { in: botIds }, deletedAt: null },
  });

  console.log(`Stocks to soft-delete (forceDeletedAt): ${stockCount}`);
  console.log(`Comments to soft-delete (deletedAt):    ${commentCount}`);

  if (!apply) {
    console.log('\nDry run. Re-run with --apply to execute.');
    return;
  }

  const now = new Date();
  const [stocks, comments] = await prisma.$transaction([
    prisma.stock.updateMany({
      where: { creatorId: { in: botIds }, forceDeletedAt: null },
      data: { forceDeletedAt: now },
    }),
    prisma.comment.updateMany({
      where: { userId: { in: botIds }, deletedAt: null },
      data: { deletedAt: now },
    }),
  ]);

  console.log(`\nStocks soft-deleted:   ${stocks.count}`);
  console.log(`Comments soft-deleted: ${comments.count}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
