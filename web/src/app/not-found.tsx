import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[50dvh] place-items-center text-center">
      <div>
        <div className="slab mx-auto inline-block bg-armband py-2 pr-8 pl-4 text-night" style={{ "--cut": "14px" } as React.CSSProperties}>
          <span className="num text-[3.4rem]">404</span>
        </div>
        <h1 className="heading mt-4 text-[2rem]">Not on the team sheet</h1>
        <p className="mt-2 text-chalk-2">This page does not exist, or the player has left the league.</p>
        <Link href="/" className="mt-5 inline-flex min-h-11 items-center rounded-md border border-line px-5 text-chalk hover:bg-stand-2">
          Back to this gameweek
        </Link>
      </div>
    </div>
  );
}
