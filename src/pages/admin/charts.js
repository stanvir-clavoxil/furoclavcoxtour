import { ArcElement, BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip } from 'chart.js';

Chart.register(BarElement, CategoryScale, LinearScale, ArcElement, Tooltip, Legend);
Chart.defaults.font.family = 'Inter, "Segoe UI", Arial, sans-serif';
Chart.defaults.color = '#123047';
export const PALETTE = ['#005578', '#007EA7', '#00B4D8', '#FFB703', '#F5E5C8', '#123047'];
