// Stub: T17 writes the real job (the 8:00 am digest to people with a task due today or overdue).
export async function sendMorningDigest(on?: string): Promise<{ sent: number }> {
  void on
  return { sent: 0 }
}
