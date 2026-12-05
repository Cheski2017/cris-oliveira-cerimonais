export const OPTIONS = Object.freeze({
  gender: ['F', 'M', 'NB'],
  age: ['Adulto', 'Adolescente', 'Criança', 'Criança de colo', 'Idoso'],
  payment: ['Inteira', 'Meia', 'Gratuita'],
  status: ['Pendente', 'Confirmado', 'Não comparecerá'],
});
export const HEADERS = ['Nome do convite *', 'DDI', 'DDD + Telefone para confirmação de presença', 'Grupo do convite', 'Observação do convite', 'Nome dos convidados *', 'Gênero', 'Faixa etária', 'Custo/pagamento', 'Situação', 'Mesa'];
export const digits = value => String(value ?? '').replace(/\D/g, '');
export const clean = value => String(value ?? '').trim();
export const uid = () => crypto.randomUUID();
export const newGuest = () => ({id: uid(), name: '', gender: '', age: '', payment: '', status: '', table: ''});
export const newInvitation = () => ({id: uid(), name: '', ddi: '55', phone: '', group: '', notes: '', guests: [newGuest()]});
export const newList = () => ({title: '', date: '', invitations: []});

export function normalizeList(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Array.isArray(input.invitations)) throw new Error('Formato da lista inválido.');
  return {
    title: clean(input.title), date: clean(input.date),
    invitations: input.invitations.map(i => {
      if (!i || typeof i !== 'object' || !Array.isArray(i.guests)) throw new Error('Formato do convite inválido.');
      return {
        id: clean(i.id), name: clean(i.name), ddi: digits(i.ddi), phone: digits(i.phone), group: clean(i.group), notes: clean(i.notes),
        guests: i.guests.map(g => {
          if (!g || typeof g !== 'object') throw new Error('Formato do convidado inválido.');
          return Object.fromEntries(['id', 'name', 'gender', 'age', 'payment', 'status', 'table'].map(k => [k, clean(g[k])]));
        }),
      };
    }),
  };
}

export function validateList(input, {complete = true} = {}) {
  const errors = [], warnings = [];
  let data;
  try { data = normalizeList(input); } catch (e) { return {errors: [{path: '', message: e.message}], warnings, data: null}; }
  const issue = (path, message) => errors.push({path, message});
  input.invitations.forEach((invite,index)=>{
    if (/[^\d+\s]/.test(String(invite.ddi ?? ''))) issue(`invitations.${index}.ddi`, `Convite ${index+1}: escreva somente os dígitos do DDI.`);
    if (/[^\d+()\s.\-]/.test(String(invite.phone ?? ''))) issue(`invitations.${index}.phone`, `Convite ${index+1}: o telefone não pode conter letras.`);
  });
  if (complete && !data.title) issue('title', 'Informe o nome do evento.');
  if (data.title.length > 160) issue('title', 'O nome do evento deve ter até 160 caracteres.');
  if (data.date && (!/^\d{4}-\d{2}-\d{2}$/.test(data.date) || Number.isNaN(Date.parse(data.date)) || new Date(data.date).toISOString().slice(0, 10) !== data.date)) issue('date', 'Informe uma data válida.');
  if (complete && !data.invitations.length) issue('invitations', 'Adicione pelo menos um convite.');
  if (data.invitations.length > 1000) issue('invitations', 'O limite por evento é de 1.000 convites.');
  let guests = 0;
  const ids = new Set(), names = new Set(), phones = new Set(), guestNames = new Set();
  const key = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
  for (const [index, i] of data.invitations.entries()) {
    const path = `invitations.${index}`, label = `Convite ${index + 1}`;
    if (!i.id || i.id.length > 80 || ids.has(i.id)) issue(path, `${label}: identificação inválida ou repetida.`);
    ids.add(i.id);
    if (complete && !i.name) issue(`${path}.name`, `${label}: informe o nome do convite.`);
    for (const [field, max] of [['name',160],['group',80],['notes',1000]]) if (i[field].length > max) issue(`${path}.${field}`, `${label}: campo acima do limite de ${max} caracteres.`);
    if (i.ddi && !/^[1-9]\d{0,2}$/.test(i.ddi)) issue(`${path}.ddi`, `${label}: o DDI deve ter de 1 a 3 dígitos e não pode começar com zero.`);
    if (i.phone) {
      if (!i.ddi) issue(`${path}.ddi`, `${label}: informe o DDI do telefone.`);
      if (i.ddi === '55' && !(/^[1-9]\d[2-5]\d{7}$/.test(i.phone) || /^[1-9]\d9\d{8}$/.test(i.phone))) issue(`${path}.phone`, `${label}: informe DDD com 2 dígitos e telefone fixo com 8 dígitos ou celular com 9 dígitos.`);
      if (i.ddi !== '55' && (i.phone.length < 6 || i.phone.length + i.ddi.length > 15)) issue(`${path}.phone`, `${label}: confira o telefone; o número completo deve ter no máximo 15 dígitos.`);
      const p = i.ddi + i.phone;
      if (phones.has(p)) warnings.push(`${label}: esse telefone também aparece em outro convite. Confira se é a mesma família.`);
      phones.add(p);
    } else warnings.push(`${label}${i.name ? ` (${i.name})` : ''}: telefone não informado.`);
    if (i.name && names.has(key(i.name))) warnings.push(`${label}: já existe um convite com esse nome.`);
    if (i.name) names.add(key(i.name));
    if (complete && !i.guests.length) issue(`${path}.guests`, `${label}: adicione pelo menos uma pessoa.`);
    guests += i.guests.length;
    for (const [j, g] of i.guests.entries()) {
      const gp = `${path}.guests.${j}`, gl = `${label}, pessoa ${j + 1}`;
      if (!g.id || g.id.length > 80 || ids.has(g.id)) issue(gp, `${gl}: identificação inválida ou repetida.`);
      ids.add(g.id);
      if (complete && !g.name) issue(`${gp}.name`, `${gl}: informe o nome individual.`);
      if (g.name.length > 160) issue(`${gp}.name`, `${gl}: o nome deve ter até 160 caracteres.`);
      if (g.name && guestNames.has(key(g.name))) warnings.push(`${gl}: esse nome individual já aparece na lista. Confira se são pessoas diferentes.`);
      if (g.name) guestNames.add(key(g.name));
      if (/\be\s+fam[ií]lia\b|\bfam[ií]lia\b/i.test(g.name)) issue(`${gp}.name`, `${gl}: escreva o nome de uma pessoa; cadastre os demais familiares separadamente.`);
      for (const field of ['gender','age','payment','status']) if (g[field] && !OPTIONS[field].includes(g[field])) issue(`${gp}.${field}`, `${gl}: opção inválida.`);
      if (g.table.length > 30) issue(`${gp}.table`, `${gl}: a mesa deve ter até 30 caracteres.`);
    }
  }
  if (guests > 3000) issue('invitations', 'O limite por evento é de 3.000 pessoas.');
  return {data, errors, warnings, counts: {invitations: data.invitations.length, guests}};
}

export function exportRows(input) {
  const checked = validateList(input);
  if (checked.errors.length) throw new Error(checked.errors[0].message);
  return checked.data.invitations.flatMap(i => i.guests.map((g, index) => [
    index === 0 ? i.name : '', index === 0 ? i.ddi : '', index === 0 ? i.phone : '',
    index === 0 ? i.group : '', index === 0 ? i.notes : '', g.name, g.gender, g.age, g.payment, g.status,
    /^\d+$/.test(g.table) && Number.isSafeInteger(Number(g.table)) ? Number(g.table) : g.table,
  ]));
}
