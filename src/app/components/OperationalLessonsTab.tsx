import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardPlus, Filter, X } from 'lucide-react';
import type { OperationalLesson } from '../types';

const AREAS = ['Procurement', 'Power / equipment', 'Transport', 'Communication', 'Staffing', 'Biosecurity', 'Feed / supplies', 'Other'];
const STATUS: OperationalLesson['status'][] = ['Open', 'In progress', 'Implemented', 'Closed'];
const today = () => new Date().toISOString().slice(0, 10);
const emptyLesson = (): Omit<OperationalLesson, 'id' | 'createdAt' | 'updatedAt'> => ({
  date: today(), area: 'Procurement', priority: 'Medium', description: '', cause: '', resolution: '', preventable: 'Partly', preventionAction: '', owner: '', targetDate: '', status: 'Open',
});

export function OperationalLessonsTab({ lessons, onSave, isReadOnly }: { lessons: OperationalLesson[]; onSave: (lesson: OperationalLesson) => void; isReadOnly: boolean }) {
  const [editing, setEditing] = useState<OperationalLesson | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [areaFilter, setAreaFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [preventableFilter, setPreventableFilter] = useState('All');
  const [form, setForm] = useState<any>(emptyLesson());
  const open = lessons.filter(l => l.status !== 'Closed' && l.status !== 'Implemented');
  const overdue = open.filter(l => l.targetDate && l.targetDate < today());
  const shown = useMemo(() => lessons.filter(l =>
    (areaFilter === 'All' || l.area === areaFilter) &&
    (statusFilter === 'All' || l.status === statusFilter) &&
    (preventableFilter === 'All' || l.preventable === preventableFilter)
  ).sort((a,b) => b.date.localeCompare(a.date)), [lessons, areaFilter, statusFilter, preventableFilter]);
  const openForm = (lesson?: OperationalLesson) => { setEditing(lesson ?? null); setForm(lesson ? { ...lesson } : emptyLesson()); setFormOpen(true); };
  const submit = (e: React.FormEvent) => { e.preventDefault(); if (!form.description.trim() || !form.cause.trim() || !form.resolution.trim() || !form.preventionAction.trim()) return; const now = Date.now(); onSave({ ...form, id: editing?.id ?? `lesson_${now}_${Math.random().toString(36).slice(2,7)}`, createdAt: editing?.createdAt ?? now, updatedAt: now }); setFormOpen(false); setEditing(null); };
  const field = (key: string, label: string, props: any = {}) => <label style={labelStyle}>{label}<input required={!['owner','targetDate'].includes(key)} value={form[key] ?? ''} onChange={e => setForm((p:any) => ({...p,[key]:e.target.value}))} style={inputStyle} {...props}/></label>;
  return <div style={{ padding: '20px 16px 100px', maxWidth: 920, margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
    <div style={{ display:'flex', justifyContent:'space-between', gap:12, alignItems:'flex-start', marginBottom:18 }}><div><h2 style={{margin:'0 0 5px', color:'#14246D', fontSize:22}}>Operational Lessons</h2><p style={{margin:0, color:'#60709B', fontSize:13, lineHeight:1.5}}>Capture challenges once, follow improvements through, and build better farm procedures.</p></div>{!isReadOnly && <button onClick={()=>openForm()} style={primary}><ClipboardPlus size={17}/> Log lesson</button>}</div>
    <div style={{display:'grid', gridTemplateColumns:'repeat(3,minmax(0,1fr))', gap:10, marginBottom:18}}>
      <Stat label="Open follow-ups" value={open.length} color="#1A2FA8"/><Stat label="Overdue" value={overdue.length} color={overdue.length ? '#C35320' : '#198754'}/><Stat label="Lessons logged" value={lessons.length} color="#6955B5"/>
    </div>
    <div style={{background:'#fff', border:'1px solid #E4E9F5', borderRadius:16, padding:12, marginBottom:14, display:'flex', flexWrap:'wrap', gap:8, alignItems:'center'}}><Filter size={16} color="#60709B"/>
      <Select value={areaFilter} onChange={setAreaFilter} options={['All',...AREAS]} label="All areas"/><Select value={statusFilter} onChange={setStatusFilter} options={['All',...STATUS]} label="All statuses"/><Select value={preventableFilter} onChange={setPreventableFilter} options={['All','Yes','No','Partly']} label="Preventable?"/>
    </div>
    {shown.length === 0 ? <div style={{textAlign:'center', padding:'48px 20px', background:'#fff', borderRadius:16, border:'1px dashed #CBD5EE', color:'#60709B'}}>No operational lessons yet. When a challenge occurs, log it here and track the improvement through to completion.</div> : <div style={{display:'grid', gap:10}}>{shown.map(l => <button key={l.id} onClick={()=>!isReadOnly && openForm(l)} style={{textAlign:'left', background:'#fff', border:'1px solid #E4E9F5', borderRadius:15, padding:15, cursor:isReadOnly?'default':'pointer'}}><div style={{display:'flex', justifyContent:'space-between', gap:10}}><b style={{color:'#172767', fontSize:14}}>{l.area} · {l.date}</b><Badge text={l.status}/></div><div style={{color:'#28395F', fontSize:14, marginTop:8, lineHeight:1.45}}>{l.description}</div><div style={{color:'#7482A8', fontSize:12, marginTop:8}}>Next improvement: {l.preventionAction}</div>{l.targetDate && <div style={{color:l.targetDate < today() && l.status !== 'Closed' && l.status !== 'Implemented' ? '#C35320':'#7482A8', fontSize:12, marginTop:5}}>Follow-up: {l.targetDate}{l.owner ? ` · ${l.owner}`:''}</div>}</button>)}</div>}
    {formOpen && <div style={overlay}><form onSubmit={submit} style={modal}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h3 style={{margin:0,color:'#14246D'}}>{editing ? 'Update lesson' : 'Log operational lesson'}</h3><button type="button" onClick={()=>{setFormOpen(false); setEditing(null)}} style={close}><X size={20}/></button></div><p style={{fontSize:12,color:'#60709B',margin:'7px 0 16px'}}>Keep it brief: document the issue, the learning, and the action that stops it recurring.</p><div style={grid}>{field('date','Date',{type:'date'})}<label style={labelStyle}>Area<select value={form.area} onChange={e=>setForm((p:any)=>({...p,area:e.target.value}))} style={inputStyle}>{AREAS.map(x=><option key={x}>{x}</option>)}</select></label><label style={labelStyle}>Priority<select value={form.priority} onChange={e=>setForm((p:any)=>({...p,priority:e.target.value}))} style={inputStyle}>{['Low','Medium','High'].map(x=><option key={x}>{x}</option>)}</select></label></div><label style={labelStyle}>What happened?<textarea required value={form.description} onChange={e=>setForm((p:any)=>({...p,description:e.target.value}))} style={textarea}/></label><label style={labelStyle}>What caused it?<textarea required value={form.cause} onChange={e=>setForm((p:any)=>({...p,cause:e.target.value}))} style={textarea}/></label><label style={labelStyle}>How was it resolved?<textarea required value={form.resolution} onChange={e=>setForm((p:any)=>({...p,resolution:e.target.value}))} style={textarea}/></label><label style={labelStyle}>Could it have been prevented?<select value={form.preventable} onChange={e=>setForm((p:any)=>({...p,preventable:e.target.value}))} style={inputStyle}>{['Yes','No','Partly'].map(x=><option key={x}>{x}</option>)}</select></label><label style={labelStyle}>What procedure or improvement prevents recurrence?<textarea required value={form.preventionAction} onChange={e=>setForm((p:any)=>({...p,preventionAction:e.target.value}))} style={textarea}/></label><div style={grid}>{field('owner','Action owner',{placeholder:'Optional'})}{field('targetDate','Target date',{type:'date'})}<label style={labelStyle}>Status<select value={form.status} onChange={e=>setForm((p:any)=>({...p,status:e.target.value}))} style={inputStyle}>{STATUS.map(x=><option key={x}>{x}</option>)}</select></label></div><button type="submit" style={{...primary,width:'100%',justifyContent:'center',marginTop:8}}><CheckCircle2 size={17}/> Save operational lesson</button></form></div>}
  </div>;
}
const Stat=({label,value,color}:{label:string;value:number;color:string})=><div style={{background:'#fff',border:'1px solid #E4E9F5',borderRadius:14,padding:'13px 12px'}}><div style={{fontSize:11,color:'#7482A8'}}>{label}</div><div style={{fontWeight:800,fontSize:23,color,marginTop:3}}>{value}</div></div>;
const Badge=({text}:{text:string})=><span style={{fontSize:11,fontWeight:700,color:'#40517E',background:'#EEF2FB',padding:'4px 8px',borderRadius:999,whiteSpace:'nowrap'}}>{text}</span>;
const Select=({value,onChange,options,label}:{value:string;onChange:(v:string)=>void;options:string[];label:string})=><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)} style={{border:'1px solid #D8E0F1',borderRadius:8,padding:'7px 8px',fontSize:12,color:'#40517E',background:'#fff'}}>{options.map(x=><option key={x}>{x}</option>)}</select>;
const primary:React.CSSProperties={border:0,borderRadius:10,padding:'10px 13px',background:'#1A2FA8',color:'#fff',fontWeight:700,fontSize:13,display:'inline-flex',alignItems:'center',gap:7,cursor:'pointer',whiteSpace:'nowrap'};
const labelStyle:React.CSSProperties={display:'grid',gap:5,color:'#34456F',fontWeight:700,fontSize:12,marginBottom:11};
const inputStyle:React.CSSProperties={boxSizing:'border-box',width:'100%',border:'1px solid #D8E0F1',borderRadius:8,padding:'9px 10px',fontSize:14,color:'#27375F',background:'#fff'};
const textarea:React.CSSProperties={...inputStyle,minHeight:62,resize:'vertical',fontFamily:'inherit'};
const grid:React.CSSProperties={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:10};
const overlay:React.CSSProperties={position:'fixed',inset:0,zIndex:200,background:'rgba(14,25,72,.45)',display:'flex',justifyContent:'center',alignItems:'flex-end'};
const modal:React.CSSProperties={boxSizing:'border-box',width:'min(680px,100%)',maxHeight:'92vh',overflowY:'auto',background:'#fff',borderRadius:'20px 20px 0 0',padding:'20px 18px 32px'};
const close:React.CSSProperties={border:0,background:'#EEF2FB',borderRadius:'50%',width:34,height:34,display:'grid',placeItems:'center',color:'#40517E',cursor:'pointer'};
