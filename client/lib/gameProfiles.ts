import User from "@/models/User";
import mongoose from "mongoose";

/**
 * Ensures a (game, gameId) Character UID can only belong to one PlayArena account,
 * preventing players from copying another player's UID to inherit 7-day stats.
 */
export async function assertUniqueGameProfile(
  userId: string,
  game: string,
  gameId: string
): Promise<void> {
  const cleanGame = String(game).toLowerCase().trim();
  const cleanGameId = String(gameId).trim();
  if (!cleanGame || !cleanGameId) return;

  const query: Record<string, unknown> = {
    gameProfiles: {
      $elemMatch: {
        game: cleanGame,
        gameId: cleanGameId,
      },
    },
  };

  if (mongoose.Types.ObjectId.isValid(userId)) {
    query._id = { $ne: new mongoose.Types.ObjectId(userId) };
  }

  const existingOwner = await User.findOne(query).select("_id username").lean();
  if (existingOwner) {
    throw new Error(
      `Character UID "${cleanGameId}" for ${cleanGame.toUpperCase()} is already linked to another athlete account (@${existingOwner.username}).`
    );
  }
}
