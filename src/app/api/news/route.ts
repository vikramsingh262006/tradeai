import { NextResponse } from 'next/server';
import { fetchAllNews } from '@/lib/news-fetcher';
import { getRecentNews, insertNews } from '@/lib/supabase';

export async function GET() {
  try {
    const news = await getRecentNews(48);
    return NextResponse.json({ success: true, data: news });
  } catch (e: any) {
    console.error('News GET error:', e);
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}

export async function POST() {
  try {
    // Fetch from all sources
    const articles = await fetchAllNews();
    console.log(`Fetched ${articles.length} articles from external sources`);

    let savedCount = 0;
    if (articles.length > 0) {
      const saved = await insertNews(articles);
      savedCount = saved?.length || 0;
    }

    // Return fresh articles from DB
    const dbNews = await getRecentNews(48);
    return NextResponse.json({ 
      success: true, 
      count: articles.length, 
      saved: savedCount,
      data: dbNews 
    });
  } catch (e: any) {
    console.error('News POST error:', e);
    return NextResponse.json({ success: false, error: e.message }, { status: 500 });
  }
}
