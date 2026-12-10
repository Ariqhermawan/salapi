import NotificationsLoading from "@/components/route-loading/NotificationsLoading";

// The page reads nothing on the server, so a tap waits only for the round trip and this frame seldom shows: it is what
// a prefetch of this route would carry (Home's bell does not prefetch, see PrototypeHomeScreen).
export default function Loading() {
  return <NotificationsLoading />;
}
