import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

// Operator controls exist only in demo mode (docs/04 "/demo"). They live in the dashboard's demo panel
// (main demo vault), so this route sends there. DEMO_MODE is read per request: the Docker build on
// Railway does not see runtime variables, so a build-time check would bake in a 404.
async function DemoRedirect(): Promise<never> {
  await connection();
  if (process.env.DEMO_MODE !== "true") notFound();
  redirect("/app?readonly");
}

export default function Demo() {
  return (
    <Suspense>
      <DemoRedirect />
    </Suspense>
  );
}
