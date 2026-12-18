import { useEffect, useState } from "react";

/**
 * Çevrimdışı (offline-first) modüller için bağlantı durumunu izler.
 * İnternet koptuğunda ilgili UI bileşenleri .offline-disabled sınıfıyla soluklaşır.
 */
export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}
