import { registrationCall } from './employeeService';

// Saves the size. Success is ONLY reported when the database confirms the write.
export async function submitSize({ code, pin, size }) {
  if (!size) return { status: 'size_required' };
  return registrationCall('submit', { code, pin, size });
}
