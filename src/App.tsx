import { useEffect, useState } from "react";
import type { Patient, VisitRepository } from "./shared/contracts";

interface AppProps {
  repository: VisitRepository;
  notice: string;
}

// Placeholder page until the real screens are built.
export default function App({ repository, notice }: AppProps) {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [status, setStatus] = useState("Loading patients…");

  useEffect(() => {
    let active = true;
    repository
      .searchPatients("")
      .then((data) => {
        if (!active) return;
        setPatients(data);
        setStatus("");
      })
      .catch(() => {
        if (active) setStatus("Could not load patients.");
      });
    return () => {
      active = false;
    };
  }, [repository]);

  return (
    <main>
      <h1>VoxSeva Health</h1>
      <p>
        <strong>{notice}</strong>
      </p>
      <p role="status">{status}</p>
      <ul>
        {patients.map((patient) => (
          <li key={patient.id}>
            <span lang="kn">{patient.name}</span> ({patient.nameEn}), {patient.age}, {patient.village}
          </li>
        ))}
      </ul>
    </main>
  );
}
