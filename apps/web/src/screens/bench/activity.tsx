/** Every change, newest first, a page at a time. */
import { useEffect } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "wouter";
import { run } from "../../api/client.js";
import { isMe, useMe } from "../../api/me.js";
import { Button, Choice, Empty, Page, Panel, Problem, Waiting } from "../../kit/index.js";
import css from "./activity.module.css";
import { ActivityRows } from "./lately.js";

type Whose = "all" | "agents" | "me";
const AT_LEAST = 10;

export default function AllActivity() {
  const [address, setAddress] = useSearchParams();
  const me = useMe();
  // A link to one change starts just above it, however long ago it was.
  const named = address.get("change");
  const from = /^A-(\d+)$/u.exec(named ?? "")?.[1];
  const whose = (address.get("who") ?? "all") as Whose;
  const query = useInfiniteQuery({
    queryKey: ["list_activity", "all", from, whose],
    initialPageParam: from && `A-${Number(from) + 4}`,
    queryFn: async ({ pageParam, signal }) => (await run("list_activity", { limit: 50, ...(whose === "all" ? {} : { by: whose === "agents" ? "assistants" as const : "people" as const }), ...(pageParam ? { before: pageParam } : {}) }, { signal })).result,
    getNextPageParam: (last) => (last.more ? last.activity.at(-1)?.id : undefined)
  });
  const all = query.data?.pages.flatMap((page) => page.activity) ?? [];
  // Only this device knows which of the people is "You".
  const activity = whose === "me" ? all.filter((entry) => isMe(entry.actor, me)) : all;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  // With several people, the last change of one can lie many pages back.
  const tooFew = activity.length < AT_LEAST && hasNextPage && !isFetchingNextPage && !query.isError;
  useEffect(() => {
    if (tooFew) void fetchNextPage();
  }, [tooFew, fetchNextPage]);

  return (
    <Page title="All changes" line="Undo takes one change back. When something newer builds on it, undo that first." back={{ href: "/", label: "Bench" }}>
      {named ? <Link href="/activity" className={css.newest}>Show the newest changes</Link> : (
        <Choice
          label="Whose changes?" hideLabel value={whose} options={[{ value: "all", label: "Everyone" }, { value: "agents", label: "Assistants" }, { value: "me", label: "You" }]}
          onChange={(value) => setAddress(value === "all" ? {} : { who: value }, { replace: true })}
        />
      )}
      <Panel>
        {query.isPending ? <Waiting rows={8} /> : query.error ? <Problem error={query.error} onRetry={() => void query.refetch()} />
          : activity.length ? <ActivityRows activity={activity} named={named} />
            : !hasNextPage && <Empty title={whose === "agents" ? "No assistant has changed anything" : "Nothing has changed yet"}>Everything you or an assistant changes is listed here, and can be taken back.</Empty>}
        {hasNextPage && <Button look="quiet" busy={isFetchingNextPage} onClick={() => void fetchNextPage()}>Show older</Button>}
      </Panel>
    </Page>
  );
}
