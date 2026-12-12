import { redirect } from "next/navigation";

export default async function StudentFormDetailRedirectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/forms/${encodeURIComponent(id)}`);
}
