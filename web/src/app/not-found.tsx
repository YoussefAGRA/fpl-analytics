import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[60dvh] place-items-center text-center">
      <div>
        <div>
          <span className="num text-8xl">404</span>
        </div>
        <h1 className="heading mt-4 text-4xl">Not on the team sheet</h1>
        <p className="mt-2 text-chalk-2">This page does not exist, or the player has left the league.</p>
        <Link href="/" className="btn-2 mt-5">
          Back to this gameweek
        </Link>
      </div>
    </div>
  );
}
