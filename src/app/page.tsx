import Link from "next/link";
import { AllergenDemo } from "@/components/allergen-demo";
import { Bill } from "@/components/bill";
import { DishPhoto } from "@/components/dish-bits";
import { rupees } from "@/lib/format";
import { showcase } from "@/server/domain/showcase";

export const dynamic = "force-dynamic";

const FEATURED = ["Masala Dosa", "Hyderabadi Chicken Biryani", "Pav Bhaji", "Gulab Jamun", "Paneer Butter Masala", "Pani Puri"];

export default async function LandingPage() {
  const { dishCount, cities, allergens, prices, sample } = await showcase();
  const featured = FEATURED.flatMap((name) => prices.filter((p) => p.name === name));
  return (
    <>
      <div className="bg-marigold lg:flex lg:h-dvh lg:max-h-[960px] lg:min-h-[640px] lg:flex-col">
        <header className="mx-auto flex h-16 w-full max-w-[1280px] shrink-0 items-center justify-between px-4 sm:px-8">
          <span className="font-display text-xl">Twiggy Genie</span>
          <nav aria-label="Account" className="flex items-center gap-5">
            <Link href="/login" className="py-2 font-semibold hover:underline">
              Log in
            </Link>
          </nav>
        </header>
        <main className="mx-auto grid w-full max-w-[1280px] flex-1 gap-10 px-4 pt-10 sm:px-8 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-stretch lg:gap-14 lg:pt-4 lg:pb-12">
          <div className="self-center">
            <h1 className="text-5xl leading-[1.02] sm:text-6xl xl:text-7xl">Tell Genie what you’re craving</h1>
            <p className="mt-6 max-w-[34ch] text-xl">It checks your allergies and budget, then waits for your yes.</p>
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <Link href="/signup" className="btn btn-primary min-h-12 px-7 text-base">
                Start ordering
              </Link>
              <a href="#connect" className="link font-semibold">
                Use your own assistant
              </a>
            </div>
          </div>
          <div className="relative min-h-[480px] sm:min-h-[540px] lg:min-h-0">
            <DishPhoto name="Masala Dosa" large eager className="absolute inset-0 h-full w-full rounded-t-2xl lg:rounded-2xl" />
            <div className="absolute inset-x-4 bottom-4 sm:right-auto sm:bottom-8 sm:left-8 sm:w-[340px]">
              <p className="mb-3 ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-paper">Mysore masala dosa for two</p>
              <Bill data={{ restaurant: sample.restaurant, items: [{ dish_id: sample.id, name: sample.name, quantity: 2, unit_price: sample.price, line_total: sample.price * 2 }], total: sample.price * 2 }}>
                <p className="font-semibold">Should I place this order?</p>
              </Bill>
            </div>
          </div>
        </main>
      </div>

      <section className="mx-auto grid max-w-[1280px] gap-12 px-4 py-20 sm:px-8 sm:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
        <div>
          <h2 className="text-4xl">Your allergies come first</h2>
          <p className="mt-4 max-w-[42ch] text-lg text-ink-2">Name one and those dishes vanish from search. If something slips past, the cart refuses it too.</p>
        </div>
        <AllergenDemo facts={allergens} total={dishCount} />
      </section>

      <section className="border-t border-rule">
        <div className="mx-auto max-w-[1280px] px-4 py-20 sm:px-8 sm:py-28">
          <h2 className="text-4xl">Eat across {cities.length} cities</h2>
          <p className="mt-4 text-lg text-ink-2">{new Intl.ListFormat("en-IN").format(cities)}</p>
          <ul className="mt-12 grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4 lg:gap-x-6">
            {featured.map((d, i) => (
              <li key={d.name} className={i === 0 || i === 5 ? "col-span-2" : ""}>
                <DishPhoto name={d.name} className="h-44 w-full rounded-xl sm:h-64" />
                <p className="mt-3 font-semibold">{d.name}</p>
                <p className="text-sm text-muted">
                  From {rupees(d.from)} at {d.places} restaurants
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="connect" className="bg-ink text-paper">
        <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-20 sm:px-8 sm:py-28 lg:grid-cols-2 lg:gap-20">
          <div>
            <h2 className="text-4xl">Already have an assistant?</h2>
            <p className="mt-4 max-w-[44ch] text-lg opacity-85">Claude Code, Cursor and other MCP apps can order here too. They follow the same rules as Genie.</p>
            <Link href="/signup" className="btn mt-8 bg-marigold text-ink hover:bg-marigold-soft">
              Get a token
            </Link>
          </div>
          <ol className="divide-y divide-paper/20 border-y border-paper/20 text-lg">
            {["Create an account and a token", "Add the server address to your assistant", "Ask it for dinner, then approve the bill"].map((step, i) => (
              <li key={step} className="flex gap-5 py-5">
                <span className="w-4 shrink-0 font-display text-marigold">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <footer className="mx-auto flex max-w-[1280px] flex-wrap items-baseline justify-between gap-x-10 gap-y-4 px-4 py-10 text-sm text-muted sm:px-8">
        <p>A contest project. Restaurants are fictional and no food is delivered.</p>
        <Link href="/credits" className="link">
          Photo credits
        </Link>
      </footer>
    </>
  );
}
