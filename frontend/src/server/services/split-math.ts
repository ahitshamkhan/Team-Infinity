// Pure split maths. No database and no "server-only": the server uses it for every
// balance and the forms use it for the live preview. Money is Prisma.Decimal, never number.
// The browser entry of the generated client carries the same Decimal class.
import { Prisma } from "../../generated/prisma/browser";

type D = InstanceType<typeof Prisma.Decimal>;

/**
 * amount / divisor in whole paisas. The first (remainder) seats get 0.01 more, so the
 * shares of seats 0 to divisor - 1 add up exactly to the amount. Other seats get 0.
 */
export function share(amount: D, divisor: number, seat: number): D {
  if (!Number.isInteger(divisor) || divisor < 1)
    throw new RangeError("divisor must be a positive integer");
  if (!Number.isInteger(seat) || seat < 0 || seat >= divisor)
    return new Prisma.Decimal(0);
  const paisas = amount.times(100);
  const base = paisas.dividedBy(divisor).floor();
  const remainder = paisas.minus(base.times(divisor));
  return base.plus(remainder.gt(seat) ? 1 : 0).dividedBy(100);
}

/** deposits + own money paid - shares. Negative means the member has to pay. */
export function memberBalance(deposits: D, ownMoney: D, shares: D): D {
  return deposits.plus(ownMoney).minus(shares);
}
