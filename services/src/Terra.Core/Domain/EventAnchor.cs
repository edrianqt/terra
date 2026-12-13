using NetTopologySuite.Geometries;

namespace Terra.Core.Domain;

public static class EventAnchor
{
    /// <summary>Point used for bbox filtering, identical to the Next.js API: the point, a line's last vertex, a polygon's first vertex.</summary>
    public static Point Of(Geometry g) => g switch
    {
        Point p => p,
        LineString l => l.EndPoint,
        Polygon poly => TerraJson.Factory.CreatePoint(poly.ExteriorRing.GetCoordinateN(0)),
        _ => g.Centroid,
    };
}
