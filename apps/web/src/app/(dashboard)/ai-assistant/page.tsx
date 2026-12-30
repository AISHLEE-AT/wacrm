'use client';
import { toast } from 'sonner';

import React, { useState, useRef } from 'react';
import { Mic, Send, Loader2, Sparkles, UploadCloud, CheckCircle2 } from 'lucide-react';

export default function StudyAiAssistantPage() {
  const [activeTab, setActiveTab] = useState<'snap_solve' | 'kural'>('snap_solve');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState('');

  const [solvePrompt, setSolvePrompt] = useState('');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [segmentCount, setSegmentCount] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        setSelectedImage(reader.result as string);
        setSegmentCount(null);
      };
      reader.readAsDataURL(file);
    }
  };

  const executeSnapAndSolve = async () => {
    if (!selectedImage && !solvePrompt) return;
    setLoading(true);
    setResponse('');
    setSegmentCount(null);
    try {
      const base64Data = selectedImage ? selectedImage.split(',')[1] : undefined;
      const mimeType = selectedImage ? selectedImage.split(';')[0].replace('data:', '') : undefined;

      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: solvePrompt || 'Explain this textbook page or study question step-by-step.',
          type: 'snap_and_solve',
          base64Image: base64Data,
          imageMimeType: mimeType,
        }),
      });
      const data = await res.json();
      if (data.result) {
        setResponse(data.result);
        if (data.segments?.count) setSegmentCount(data.segments.count);
      } else if (data.error) {
        toast(data.error);
      }
    } catch {
      toast('Could not analyze textbook photo.');
    } finally {
      setLoading(false);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = async () => {
          const base64Data = reader.result?.toString().split(',')[1];
          if (base64Data) {
            setLoading(true);
            setResponse('');
            try {
              const res = await fetch('/api/ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: '', base64Audio: base64Data }),
              });
              const data = await res.json();
              if (data.result) setResponse(data.result);
            } catch {
              toast('Failed to process audio question.');
            } finally {
              setLoading(false);
            }
          }
        };
      };

      mediaRecorder.start();
      setIsRecording(true);
    } catch {
      toast('Microphone permission denied.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      setIsRecording(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6 rounded-2xl border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border pb-4">
        <div>
          <h1 className="text-xl font-black text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-400" />
            <span>Snap &amp; Solve + Voice Study Lab</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Upload textbook photos or ask voice questions for instant step-by-step academic solutions.
          </p>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => { setActiveTab('snap_solve'); setResponse(''); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'snap_solve' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles size={15} /> Snap &amp; Solve Photo
        </button>
        <button
          type="button"
          onClick={() => { setActiveTab('kural'); setResponse(''); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
            activeTab === 'kural' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'
          }`}
        >
          <Mic size={15} /> Voice Doubt Solver
        </button>
      </div>

      {activeTab === 'snap_solve' && (
        <div className="space-y-4">
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-border hover:border-primary rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer transition bg-background/40"
          >
            <input type="file" ref={fileInputRef} onChange={handleImageUpload} accept="image/*" className="hidden" />
            {selectedImage ? (
              <img src={selectedImage} alt="Textbook upload" className="max-h-56 rounded-xl object-contain border border-border" />
            ) : (
              <div className="flex flex-col items-center text-muted-foreground gap-2 py-4">
                <UploadCloud size={28} />
                <span className="text-xs font-semibold">Click to upload Maths, Science, or Question Paper photo</span>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={solvePrompt}
              onChange={(e) => setSolvePrompt(e.target.value)}
              placeholder="Optional question (e.g. Solve Q3 with steps in English & Tamil)..."
              className="flex-1 bg-background border border-border rounded-xl px-3.5 py-2.5 text-sm text-foreground"
            />
            <button
              type="button"
              onClick={executeSnapAndSolve}
              disabled={loading || (!selectedImage && !solvePrompt)}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center gap-1.5"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>Solve</span>
            </button>
          </div>
        </div>
      )}

      {activeTab === 'kural' && (
        <div className="p-6 rounded-2xl bg-background/60 border border-border flex flex-col items-center text-center space-y-4">
          <p className="text-xs text-muted-foreground">Tap below and speak any study question or admissions query in English or Tamil.</p>
          <button
            type="button"
            onClick={isRecording ? stopRecording : startRecording}
            disabled={loading}
            className={`px-6 py-3 rounded-2xl font-extrabold text-xs flex items-center gap-2 transition ${
              isRecording ? 'bg-red-500 text-white' : 'bg-emerald-500 text-slate-950'
            }`}
          >
            <Mic className="w-4 h-4" />
            <span>{isRecording ? 'Stop & Solve Recording' : 'Start Voice Question'}</span>
          </button>
        </div>
      )}

      {response && (
        <div className="p-4 rounded-2xl bg-background border border-emerald-500/30 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Solution Ready
            </span>
            {segmentCount !== null && <span>{segmentCount} regions analyzed</span>}
          </div>
          <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">{response}</p>
        </div>
      )}
    </div>
  );
}
