// room passes are kept per room in localStorage and sent with every room request
export const roomPassKey = (roomId: string) => `roomToken:${roomId}`;

export function roomHeaders(roomId: string): Record<string, string> {
  return {
    authorization: localStorage.getItem("token") ?? "",
    "x-room-token": localStorage.getItem(roomPassKey(roomId)) ?? "",
  };
}
