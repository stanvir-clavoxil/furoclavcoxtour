// Friendly, non-technical messages for every status the backend can return.
export const MESSAGES = {
  ok: { tone: 'success', title: 'Done', text: '' },
  role_required: { tone: 'error', title: 'Please choose your role', text: 'Tap PSO, DSM or RH first, then enter your code.' },
  invalid_role: { tone: 'error', title: 'Please choose your role', text: 'Tap PSO, DSM or RH first, then enter your code.' },
  invalid_code: { tone: 'error', title: 'Invalid employee code', text: 'Please check your DSM/PSO code. Use only letters, numbers, and the characters . _ / - (no spaces needed).' },
  not_found: { tone: 'error', title: 'Employee not found', text: 'We could not find this DSM/PSO code. Please check the code, including any leading zeros, or contact your regional admin.' },
  inactive: { tone: 'warning', title: 'Inactive employee', text: 'This employee record is not active for the celebration. Please contact your regional admin.' },
  pin_required: { tone: 'error', title: 'Verification PIN required', text: 'Please enter the verification PIN you received from your admin.' },
  verification_failed: { tone: 'error', title: 'Code or PIN is incorrect', text: 'The DSM/PSO code or verification PIN is not correct. After 5 wrong attempts the code is locked for 15 minutes.' },
  size_required: { tone: 'error', title: 'T-shirt size not selected', text: 'Please choose one of the six sizes before submitting.' },
  invalid_size: { tone: 'error', title: 'Invalid size', text: 'Please choose S, M, L, XL, XXL or XXXL.' },
  duplicate: { tone: 'warning', title: 'Your T-shirt size has already been registered.', text: 'Only one registration is allowed per employee. If it needs correcting, please contact your admin.' },
  registration_closed: { tone: 'warning', title: 'Registration closed', text: 'T-shirt size registration is currently closed.' },
  registration_not_open: { tone: 'info', title: 'Registration not open yet', text: 'T-shirt size registration has not opened yet. Please check back soon.' },
  deadline_passed: { tone: 'warning', title: 'Registration deadline exceeded', text: 'The deadline for T-shirt size registration has passed. Please contact your admin.' },
  rate_limited: { tone: 'warning', title: 'Too many attempts', text: 'Please wait a few minutes and try again.' },
  network: { tone: 'error', title: 'Network connection failure', text: 'We could not reach the server. Check your internet connection and try again.' },
  database: { tone: 'error', title: 'Database connection failure', text: 'The registration server is not responding right now. Please try again in a few minutes.' },
  server_error: { tone: 'error', title: 'Database connection failure', text: 'The registration server is not responding right now. Please try again in a few minutes.' },
  backend_not_configured: { tone: 'info', title: 'Backend not yet connected', text: 'The campaign database has not been connected yet, so registrations cannot be saved. Please check back soon.' },
  unauthorized: { tone: 'error', title: 'Unauthorized admin access', text: 'You are not signed in as an active administrator.' },
  unknown: { tone: 'error', title: 'Something went wrong', text: 'Please try again. If the problem continues, contact your admin.' },
  // image + excel
  invalid_image: { tone: 'error', title: 'Invalid image format', text: 'Please choose a JPG, JPEG, PNG or WEBP photo.' },
  image_too_large: { tone: 'error', title: 'Oversized image', text: 'This photo is larger than the allowed size. Please choose a smaller photo.' },
  image_decode: { tone: 'error', title: 'Could not open this photo', text: 'The file may be damaged or in an unsupported format (for example HEIC). Please choose a JPG or PNG.' },
  missing_frame: { tone: 'warning', title: 'Missing frame', text: 'The approved campaign frame has not been published yet. Please check back soon.' },
  frame_no_alpha: { tone: 'error', title: 'Frame has no transparency', text: 'The campaign frame file has no transparent area, so a photo cannot be placed behind it. The admin has been asked to upload a transparent version.' },
  invalid_excel: { tone: 'error', title: 'Invalid Excel format', text: 'Please upload the employee master as .xlsx or .csv with the columns: DSM/PSO Code, Full Name, Designation, Region Name, Size.' },
  duplicate_employees: { tone: 'error', title: 'Duplicate employee records', text: 'The file contains the same designation and code more than once (the same code is allowed for different designations). Please fix the highlighted rows.' },
  export_failed: { tone: 'error', title: 'Excel export failure', text: 'The workbook could not be created. Please try again.' },
};

export function messageFor(code) {
  return MESSAGES[code] || MESSAGES.unknown;
}
