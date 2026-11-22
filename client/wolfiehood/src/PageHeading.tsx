import { useEffect } from 'react';

export default function PageHeading({ title }: { title: string }) {
    useEffect(() => {
        document.title = title === 'Wolfiehood' ? title : `${title} · Wolfiehood`;
    }, [title]);

    return <h1>{title}</h1>;
}
