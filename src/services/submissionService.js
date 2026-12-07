import { registrationCall } from './employeeService';

// Saves the size. Success is ONLY reported when the database confirms the write.
export async function submitSize({ role, code, pin, size }) {
  if (!size) return { status: 'size_required' };
  return registrationCall('submit', { role, code, pin, size });
}
