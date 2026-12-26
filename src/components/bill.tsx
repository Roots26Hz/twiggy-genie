import type { ReactNode } from "react";
import { rupees } from "@/lib/format";

export interface BillData {
  restaurant: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }[];
  total: number;
  address?: string;
  eta?: number;
  warnings?: string[];
}

/** The preview as a till slip. Nothing is ordered while it is on screen. */
export function Bill({ data, children }: { data: BillData; children?: ReactNode }) {
  return (
    <div className="slip-shadow w-full max-w-sm">
      <div className="slip rounded-t-lg px-5 pt-5">
        <p className="font-display text-xl">{data.restaurant}</p>
        <table className="mt-4 w-full text-sm">
          <caption className="sr-only">Items in this order</caption>
          <thead className="sr-only">
            <tr>
              <th>Dish</th>
              <th>Price each</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((i) => (
              <tr key={i.dish_id} className="align-top">
                <td className="py-1 pr-3">
                  <span className="mr-2 inline-block min-w-4 font-semibold tabular-nums">{i.quantity}</span>
                  {i.name}
                </td>
                <td className="px-2 py-1 text-right whitespace-nowrap text-muted tabular-nums">{i.quantity > 1 ? `at ${rupees(i.unit_price)}` : ""}</td>
                <td className="py-1 text-right font-medium tabular-nums">{rupees(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 flex items-baseline justify-between border-t border-dashed border-rule-strong pt-3">
          <span className="font-semibold">Total</span>
          <span className="font-display text-3xl tabular-nums">{rupees(data.total)}</span>
        </p>
        {(data.address || data.eta) && (
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {data.address && (
              <>
                <dt className="text-muted">Deliver to</dt>
                <dd>{data.address}</dd>
              </>
            )}
            {data.eta && (
              <>
                <dt className="text-muted">Arrives in</dt>
                <dd className="tabular-nums">about {data.eta} minutes</dd>
              </>
            )}
          </dl>
        )}
        {data.warnings?.map((w) => (
          <p key={w} className="mt-3 rounded-md bg-marigold-soft px-3 py-2 text-sm">
            {w.replace("the user's", "your").replace(" Tell them before ordering.", "")}
          </p>
        ))}
        {children && <div className="mt-4">{children}</div>}
      </div>
    </div>
  );
}
