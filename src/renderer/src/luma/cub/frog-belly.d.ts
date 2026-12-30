import type { CustomAction, ExpressionId, StateId } from "@meowsora/bloub-core";
import type { AvatarOptions } from "@meowsora/bloub-core/player";

export type FrogFinish = "plush" | "flat" | "sticker" | "matrix";

/** 传给 mountAvatar 或 BloubBot 的参数。默认毛绒、待机。 */
export function frogAvatar(options?: {
  finish?: FrogFinish;
  state?: StateId;
}): Required<Pick<AvatarOptions, "shape" | "expression" | "color" | "material" | "state">>;

/** 笑：play(frogLaugh)。 */
export const frogLaugh: CustomAction;

export const frogFinishes: Record<FrogFinish, NonNullable<AvatarOptions["material"]>>;

/** 原装 9 种表情的蛙版。 */
export function frogExpression(id: ExpressionId): NonNullable<AvatarOptions["expression"]>;
