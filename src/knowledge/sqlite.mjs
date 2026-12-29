import {
  execFileSync
} from 'node:child_process'
export const loadKnowledge = () => execFileSync('sqlite3', ['-readonly', 'database/asistente.db', 'SELECT clave,valor FROM conocimiento;'], {
  encoding: 'utf8',
  timeout: 2000
});
